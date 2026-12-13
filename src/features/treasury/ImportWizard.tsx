import { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, FileUp, Plus } from "lucide-react";
import { categoryHistory, existingForDedup, listRules, recordImport, TxInput } from "../../db/repositories/finance";
import { today } from "../../lib/dates";
import { addMonths, monthLabel, statementDates, statementFor, TX_KIND_LABEL, TxKind } from "../../lib/finance";
import { formatMoney } from "../../lib/money";
import { ImportedFile, native } from "../../services/native";
import {
  ColumnMap,
  decodeText,
  detectFormat,
  guessColumns,
  ImportFormat,
  parseCsv,
  parseOfx,
  parseTextLines,
  parseXlsx,
  RawLine,
  RawTable,
  tableToLines,
  toTable,
} from "../../services/finance-import/parse";
import { buildHistory, buildReview, ReviewRow, rowProblem } from "../../services/finance-import/review";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { MoneyInput, useFinRefs } from "./shared";

type Step = "source" | "columns" | "review" | "done";

const STEPS: [Step, string][] = [
  ["source", "Arquivo"],
  ["columns", "Colunas"],
  ["review", "Revisão"],
  ["done", "Resumo"],
];

/**
 * Importação de extratos e faturas em etapas: arquivo → formato → extração → (colunas) →
 * revisão com duplicatas e categorias → confirmação → resumo. Nada é gravado antes da
 * confirmação, e linhas suspeitas chegam desmarcadas.
 */
export function ImportWizard({ onClose }: { onClose: () => void }) {
  const refs = useFinRefs();
  const { fail, toast, confirm } = useFeedback();
  const [step, setStep] = useState<Step>("source");
  const [target, setTarget] = useState("");
  const [file, setFile] = useState<ImportedFile | null>(null);
  const [format, setFormat] = useState<ImportFormat | null>(null);
  const [table, setTable] = useState<RawTable | null>(null);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [lines, setLines] = useState<RawLine[]>([]);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [invert, setInvert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [skippedLines, setSkippedLines] = useState(0);
  const [result, setResult] = useState<{ imported: number; skipped: number; dupIn: number; dupOut: number } | null>(null);

  const accountId = target.startsWith("acc:") ? target.slice(4) : null;
  const card = target.startsWith("card:") ? (refs.cards.find((c) => c.id === target.slice(5)) ?? null) : null;
  const [statement, setStatement] = useState<string | null>(null);
  const currentStatement = card ? statementFor(today(), card) : null;
  const st = statement ?? (card ? addMonths(currentStatement!, -1) : null);
  // Ano das datas sem ano: vencimento da fatura escolhida, ou hoje para extratos.
  const refDate = card && st ? statementDates(st, card).due : today();

  const review = async (raw: RawLine[], inv = invert) => {
    const dated = raw.filter((l) => l.date).map((l) => l.date!) as string[];
    const minD = dated.length ? dated.reduce((a, b) => (a < b ? a : b)) : today();
    const maxD = dated.length ? dated.reduce((a, b) => (a > b ? a : b)) : today();
    const [existing, history, rules] = await Promise.all([existingForDedup({ accountId, cardId: card?.id }, minD, maxD), categoryHistory(), listRules()]);
    setRows(buildReview(raw, { accountId, card }, existing, buildHistory(history), refs.categories, { invert: inv, cards: refs.cards, rules }));
    setStep("review");
  };

  const pickFile = async () => {
    setWarning(null);
    try {
      const f = await native.importFinanceFile();
      if (!f) return;
      setBusy(true);
      setFile(f);
      const bytes = await native.readStoredFile(f.storedPath);
      const fmt = detectFormat(f.originalName, bytes);
      setFormat(fmt);
      if (!fmt) throw new Error("Formato não reconhecido. Use CSV, OFX, XLSX, PDF com texto ou TXT.");
      if (fmt === "csv" || fmt === "xlsx") {
        const t = toTable(fmt === "csv" ? parseCsv(decodeText(bytes)) : parseXlsx(bytes));
        if (!t.rows.length) throw new Error("A planilha não tem linhas de dados.");
        setTable(t);
        setMap(guessColumns(t));
        setStep("columns");
        return;
      }
      let raw: RawLine[];
      if (fmt === "ofx") {
        const r = parseOfx(decodeText(bytes));
        if (r.isCreditCard && !card) setWarning("Este OFX é de cartão de crédito, mas o destino escolhido é uma conta. Confira antes de importar.");
        raw = r.lines;
      } else {
        const textLines =
          fmt === "pdf" ? await (await import("../../services/finance-import/pdfText")).extractPdfLines(bytes) : decodeText(bytes).split(/\r?\n/);
        const r = parseTextLines(textLines, refDate);
        setSkippedLines(r.skipped);
        raw = r.lines;
        if (fmt === "pdf" && textLines.join("").trim() === "")
          setWarning("O PDF não tem texto extraível (provavelmente é digitalizado). Não há OCR neste app: adicione as linhas manualmente abaixo.");
        else if (!raw.length)
          setWarning("Nenhum lançamento foi reconhecido no texto. O layout pode ser diferente do esperado; adicione as linhas manualmente ou exporte o arquivo em CSV/OFX no banco.");
      }
      setLines(raw);
      await review(raw);
    } catch (e) {
      fail(e, "Falha ao ler o arquivo");
    } finally {
      setBusy(false);
    }
  };

  const preview = useMemo(() => (table && map ? tableToLines({ ...table, rows: table.rows.slice(0, 6) }, map, refDate) : []), [table, map, refDate]);

  const applyColumns = async () => {
    if (!table || !map) return;
    setBusy(true);
    try {
      const raw = tableToLines(table, map, refDate);
      setLines(raw);
      await review(raw);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const update = (key: string, patch: Partial<ReviewRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const selected = rows.filter((r) => r.include);
  const problems = selected.map(rowProblem).filter(Boolean).length;
  const total = selected.reduce((s, r) => s + (r.amount ?? 0) * (r.kind === "income" || r.kind === "refund" ? 1 : -1), 0);

  const confirmImport = async () => {
    if (!file || !format) return;
    // Nunca em silêncio: se há linhas marcadas como possível duplicata incluídas, o usuário confirma.
    const flaggedIn = selected.filter((r) => r.duplicate).length;
    if (flaggedIn) {
      const ok = await confirm({
        title: `Importar ${flaggedIn} ${flaggedIn === 1 ? "linha marcada" : "linhas marcadas"} como possível duplicata?`,
        body: "Elas continuam marcadas na lista. Importe se forem lançamentos distintos de verdade (ex.: dois cafés iguais no mesmo dia); senão, volte e desmarque.",
        confirmLabel: "Importar assim mesmo",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const inputs: TxInput[] = selected.map((r) => ({
        kind: r.kind,
        amount: r.amount!,
        date: r.date!,
        description: r.description,
        categoryId: r.categoryId,
        accountId: card ? null : accountId,
        cardId: card ? card.id : r.kind === "card_payment" ? r.counterpartId : null,
        toAccountId: r.kind === "transfer" ? r.counterpartId : null,
        statement: card ? st : null,
        installmentNo: r.installment?.no ?? null,
        installmentTotal: r.installment?.total ?? null,
        importRef: r.importRef,
        notes: r.installment ? `Parcela ${r.installment.no}/${r.installment.total} (informada no arquivo)` : "",
      }));
      const skipped = rows.length - selected.length + skippedLines;
      const res = await recordImport(
        { fileName: file.originalName, storedPath: file.storedPath, format, accountId: card ? null : accountId, cardId: card?.id ?? null, skipped },
        inputs,
      );
      setResult({
        imported: res.imported,
        skipped,
        dupIn: selected.filter((r) => r.duplicate).length,
        dupOut: rows.filter((r) => r.duplicate && !r.include).length,
      });
      setStep("done");
      toast(`${res.imported} movimentações importadas.`, "ok");
    } catch (e) {
      fail(e, "A importação não foi concluída");
    } finally {
      setBusy(false);
    }
  };

  const kindOptions = (r: ReviewRow) => {
    const opts: { v: string; l: string }[] = card
      ? [
          { v: "expense", l: "Compra" },
          { v: "refund", l: "Estorno" },
        ]
      : [
          { v: "expense", l: "Despesa" },
          { v: "income", l: "Receita" },
          { v: "refund", l: "Reembolso" },
          ...refs.accounts.filter((a) => a.id !== accountId).map((a) => ({ v: `transfer:${a.id}`, l: `Transferência → ${a.name}` })),
          ...refs.cards.map((c) => ({ v: `card_payment:${c.id}`, l: `Pagamento fatura ${c.name}` })),
        ];
    const value = r.kind === "transfer" || r.kind === "card_payment" ? `${r.kind}:${r.counterpartId ?? ""}` : r.kind;
    return { opts, value };
  };

  const header = (
    <ol className="wizard-steps">
      {STEPS.filter(([s]) => s !== "columns" || table).map(([s, l]) => (
        <li key={s} className={s === step ? "on" : ""}>
          {l}
        </li>
      ))}
    </ol>
  );

  return (
    <Modal
      title="Importar extrato ou fatura"
      onClose={onClose}
      wide
      className="import-modal"
      footer={
        step === "review" ? (
          <>
            <button className="btn ghost" onClick={() => setStep(table ? "columns" : "source")}>
              <ArrowLeft /> Voltar
            </button>
            <span className="muted small" style={{ flex: 1 }}>
              {selected.length} de {rows.length} marcadas · saldo das marcadas {formatMoney(total)}
              {problems ? ` · ${problems} com pendência` : ""}
            </span>
            <button className="btn primary" disabled={busy || !selected.length || problems > 0} onClick={confirmImport}>
              <Check /> Importar {selected.length}
            </button>
          </>
        ) : step === "done" ? (
          <>
            <span style={{ flex: 1 }} />
            <button className="btn primary" onClick={onClose}>
              Concluir
            </button>
          </>
        ) : undefined
      }
    >
      {header}
      {step === "source" && (
        <div className="wizard-body">
          <div className="field">
            <label>1. Para onde vão as movimentações?</label>
            <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Escolha a conta (extrato) ou o cartão (fatura)…</option>
              <optgroup label="Contas: extrato bancário">
                {refs.accounts.map((a) => (
                  <option key={a.id} value={`acc:${a.id}`}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Cartões: fatura">
                {refs.cards.map((c) => (
                  <option key={c.id} value={`card:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          {card && currentStatement && (
            <div className="field">
              <label>Fatura do arquivo</label>
              <select className="select" value={st ?? ""} onChange={(e) => setStatement(e.target.value)}>
                {Array.from({ length: 8 }, (_, i) => addMonths(currentStatement, 1 - i)).map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)} (vence {statementDates(m, card).due.split("-").reverse().join("/")})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label>2. Escolha o arquivo</label>
            <button className="btn" disabled={!target || busy} onClick={pickFile}>
              <FileUp /> {busy ? "Lendo…" : "Selecionar arquivo"}
            </button>
          </div>
          <p className="muted small">
            Formatos: <b>OFX</b> (mais confiável), <b>CSV</b>, <b>XLSX</b>, <b>PDF com texto</b> e TXT. O arquivo é copiado para a pasta do app,
            como registro da origem, e lido só neste computador. PDFs digitalizados não têm texto, e nesse caso os lançamentos podem ser
            digitados na revisão.
          </p>
          {refs.accounts.length === 0 && refs.cards.length === 0 && <p className="warn-text">Cadastre uma conta ou um cartão antes de importar.</p>}
        </div>
      )}

      {step === "columns" && table && map && (
        <div className="wizard-body">
          <p className="muted small">
            {file?.originalName} · {format?.toUpperCase()} · {table.rows.length} linhas. Confira quais colunas trazem cada informação.
          </p>
          <div className="field-row">
            {(
              [
                ["date", "Data"],
                ["description", "Descrição"],
              ] as const
            ).map(([k, l]) => (
              <div className="field" key={k}>
                <label>{l}</label>
                <select className="select" value={map[k]} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })}>
                  {table.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {(
              [
                ["amount", "Valor (com sinal)"],
                ["debit", "ou Débito"],
                ["credit", "e Crédito"],
              ] as const
            ).map(([k, l]) => (
              <div className="field" key={k}>
                <label>{l}</label>
                <select
                  className="select"
                  value={map[k] ?? ""}
                  onChange={(e) => {
                    const v = e.target.value === "" ? null : Number(e.target.value);
                    setMap(k === "amount" ? { ...map, amount: v, ...(v != null ? { debit: null, credit: null } : {}) } : { ...map, [k]: v, ...(v != null ? { amount: null } : {}) });
                  }}
                >
                  <option value="">—</option>
                  {table.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="mini-head">Prévia</div>
          <table className="ledger">
            <tbody>
              {preview.map((l, i) => (
                <tr key={i} className="static">
                  <td className="mono">{l.date ? l.date.split("-").reverse().join("/") : <span className="warn-text">data?</span>}</td>
                  <td>{l.description}</td>
                  <td className="num mono">{l.amount != null ? formatMoney(l.amount) : <span className="warn-text">valor?</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="modal-foot" style={{ padding: "16px 0 0", border: 0 }}>
            <button className="btn ghost" onClick={() => setStep("source")}>
              <ArrowLeft /> Voltar
            </button>
            <span style={{ flex: 1 }} />
            <button className="btn primary" disabled={busy} onClick={applyColumns}>
              Continuar
            </button>
          </div>
        </div>
      )}

      {step === "review" && (
        <div className="wizard-body">
          {warning && (
            <p className="warn-text">
              <AlertTriangle size={14} /> {warning}
            </p>
          )}
          <div className="filters">
            <span className="muted small">
              {file?.originalName} · {format?.toUpperCase()} · destino: {card ? `${card.name}, fatura de ${monthLabel(st!)}` : refs.accounts.find((a) => a.id === accountId)?.name}
              {skippedLines ? ` · ${skippedLines} linhas de saldo/total ignoradas` : ""}
            </span>
            <span className="grow" />
            <label className="check small">
              <input
                type="checkbox"
                checked={invert}
                onChange={(e) => {
                  setInvert(e.target.checked);
                  review(lines, e.target.checked).catch(fail);
                }}
              />
              Inverter sinais
            </label>
            <button
              className="btn ghost small"
              onClick={() =>
                setRows((rs) => [
                  ...rs,
                  {
                    key: `m${Date.now()}`,
                    include: true,
                    date: today(),
                    description: "",
                    amount: null,
                    kind: "expense",
                    counterpartId: null,
                    categoryId: null,
                    categorySuggested: false,
                    duplicate: null,
                    duplicateHint: null,
                    note: "Linha adicionada manualmente.",
                    importRef: null,
                    raw: "",
                  },
                ])
              }
            >
              <Plus /> Adicionar linha
            </button>
          </div>
          <div className="review-scroll">
            <table className="ledger review">
              <thead>
                <tr>
                  <th style={{ width: 30 }} />
                  <th style={{ width: 132 }}>Data</th>
                  <th>Descrição</th>
                  <th style={{ width: 150 }}>Tipo</th>
                  <th style={{ width: 160 }}>Categoria</th>
                  <th style={{ width: 130 }} className="num">
                    Valor
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const { opts, value } = kindOptions(r);
                  const side = r.kind === "income" ? "income" : "expense";
                  const problem = r.include ? rowProblem(r) : null;
                  return (
                    <tr key={r.key} className={`static ${r.include ? "" : "excluded"} ${r.duplicate ? `dup-${r.duplicate}` : ""}`}>
                      <td>
                        <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} aria-label="Importar esta linha" />
                      </td>
                      <td>
                        <input className="input compact" type="date" value={r.date ?? ""} onChange={(e) => update(r.key, { date: e.target.value || null })} />
                      </td>
                      <td>
                        <input className="input compact" value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} />
                        {(r.duplicateHint || r.note || problem || r.installment) && (
                          <div className="row-notes">
                            {r.duplicate && <span className="badge warn">{r.duplicate === "exact" ? "duplicata" : r.duplicate === "probable" ? "possível duplicata" : "repetida no arquivo"}</span>}
                            {r.installment && (
                              <span className="badge">
                                parcela {r.installment.no}/{r.installment.total}
                              </span>
                            )}
                            {r.duplicateHint && <span>{r.duplicateHint}</span>}
                            {r.note && <span>{r.note}</span>}
                            {problem && <span className="warn-text">{problem}</span>}
                          </div>
                        )}
                      </td>
                      <td>
                        <select
                          className="select compact"
                          value={value}
                          onChange={(e) => {
                            const [k, cp] = e.target.value.split(":");
                            update(r.key, { kind: k as TxKind, counterpartId: cp ?? null, categoryId: k === "transfer" || k === "card_payment" ? null : r.categoryId });
                          }}
                        >
                          {opts.map((o) => (
                            <option key={o.v} value={o.v}>
                              {o.l}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {r.kind === "transfer" || r.kind === "card_payment" ? (
                          <span className="faint small">{TX_KIND_LABEL[r.kind]}</span>
                        ) : (
                          <select
                            className={`select compact ${r.categorySuggested ? "suggested" : ""}`}
                            value={r.categoryId ?? ""}
                            title={r.categorySuggested ? "Categoria sugerida pelo histórico ou por palavra-chave" : undefined}
                            onChange={(e) => update(r.key, { categoryId: e.target.value || null, categorySuggested: false })}
                          >
                            <option value="">Sem categoria</option>
                            {refs.categories
                              .filter((c) => c.kind === side)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        )}
                      </td>
                      <td className="num">
                        <MoneyInput value={r.amount} onChange={(v) => update(r.key, { amount: v })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Linhas desmarcadas não são gravadas. Possíveis duplicatas chegam desmarcadas. Categorias em âmbar foram sugeridas e podem ser
            trocadas.
          </p>
        </div>
      )}

      {step === "done" && result && (
        <div className="wizard-body">
          <div className="mc-start-title">Importação concluída</div>
          <p>
            <b>{result.imported}</b> movimentações gravadas a partir de <b>{file?.originalName}</b>
            {result.skipped ? `; ${result.skipped} ${result.skipped === 1 ? "linha ficou" : "linhas ficaram"} de fora` : ""}.
          </p>
          {(result.dupIn > 0 || result.dupOut > 0) && (
            <p>
              Possíveis duplicatas: <b>{result.dupIn}</b> importada{result.dupIn === 1 ? "" : "s"} por sua escolha, <b>{result.dupOut}</b> deixada
              {result.dupOut === 1 ? "" : "s"} de fora.
            </p>
          )}
          <p className="muted small">
            O arquivo original foi guardado na pasta do app. Para desfazer o lote inteiro, use Relatórios → Importações. Cada movimentação
            importada mostra a origem ao ser aberta.
          </p>
        </div>
      )}
    </Modal>
  );
}

