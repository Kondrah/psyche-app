import { Exportable } from "../../components/ui/Exportable";
import { useState } from "react";
import { Download, FileText, Undo2 } from "lucide-react";
import {
  cardTotals,
  categoryTotals,
  listImports,
  listTransactions,
  monthlyTotals,
  monthsWithData,
  TxFilter,
  undoImport,
} from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { isoToLocalDate } from "../../lib/dates";
import { addMonths, currentMonth, monthLabel, TX_KIND_LABEL } from "../../lib/finance";
import { formatAmount, formatMoney } from "../../lib/money";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { formatDateBr, PeriodBar, RangeSize, useFinRefs } from "./shared";

const csvCell = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Relatórios: tabelas por mês e categoria, projeção identificada como estimativa e exportação. */
export function ReportsView() {
  const refs = useFinRefs();
  const { fail, toast, confirm } = useFeedback();
  const [month, setMonth] = useState(currentMonth());
  const [size, setSize] = useState<RangeSize>(6);
  const [source, setSource] = useState("");
  const [category, setCategory] = useState("");
  const from = addMonths(month, -(size - 1));
  const { data: totals = new Map() } = useQuery(() => monthlyTotals(from, month), [from, month], ["finance"]);
  const { data: cats = [] } = useQuery(() => categoryTotals(from, month), [from, month], ["finance"]);
  const { data: inc = [] } = useQuery(() => categoryTotals(from, month, "income"), [from, month], ["finance"]);
  const { data: byCard = [] } = useQuery(() => cardTotals(from, month), [from, month], ["finance"]);
  const { data: dataMonths = [] } = useQuery(monthsWithData, [], ["finance"]);
  const { data: imports = [] } = useQuery(listImports, [], ["finance"]);
  const { data: future } = useQuery(() => monthlyTotals(addMonths(currentMonth(), 1), addMonths(currentMonth(), 6)), [], ["finance"]);
  const { data: futureCommitted = [] } = useQuery(
    () => listTransactions({ fromMonth: addMonths(currentMonth(), 1), toMonth: addMonths(currentMonth(), 6), kinds: ["expense"] }),
    [],
    ["finance"],
  );

  const months = Array.from({ length: size }, (_, i) => addMonths(from, i));
  const sumOf = (k: "income" | "netExpense" | "refunds" | "result") => months.reduce((s, m) => s + (totals.get(m)?.[k] ?? 0), 0);

  // Estimativa: média das despesas dos últimos 3 meses completos com dados. Só com base suficiente.
  const full = dataMonths.filter((m) => m < currentMonth()).slice(-3);
  const { data: avgTotals } = useQuery(async () => (full.length >= 3 ? monthlyTotals(full[0], full[2]) : null), [full.join()], ["finance"]);
  const average =
    avgTotals && full.length >= 3 ? Math.round(full.reduce((s, m) => s + (avgTotals.get(m)?.netExpense ?? 0), 0) / full.length) : null;

  const filter = (): TxFilter => ({
    fromMonth: from,
    toMonth: month,
    categoryId: category || undefined,
    accountId: source.startsWith("acc:") ? source.slice(4) : undefined,
    cardId: source.startsWith("card:") ? source.slice(5) : undefined,
    order: "date_asc",
  });

  const exportCsv = async () => {
    try {
      const rows = await listTransactions(filter());
      const lines = [
        ["Data", "Tipo", "Situação", "Descrição", "Categoria", "Conta/cartão", "Fatura", "Parcela", "Valor", "Observações"].join(";"),
        ...rows.map((t) =>
          [
            formatDateBr(t.date),
            TX_KIND_LABEL[t.kind],
            t.status === "planned" ? "Prevista" : "Realizada",
            t.description,
            t.kind === "transfer" || t.kind === "card_payment" ? "" : refs.catName(t.categoryId),
            refs.sourceName(t),
            t.statement ?? "",
            t.installmentTotal ? `${t.installmentNo}/${t.installmentTotal}` : "",
            (t.kind === "expense" || t.kind === "card_payment" || t.kind === "transfer" ? "-" : "") + formatAmount(t.amount).replace(/\./g, ""),
            t.notes,
          ]
            .map((c) => csvCell(String(c)))
            .join(";"),
        ),
      ];
      const path = await native.saveTextFile(`movimentacoes-${from}-a-${month}.csv`, "﻿" + lines.join("\r\n"), "CSV", "csv");
      if (path) toast(`${rows.length} movimentações exportadas.`, "ok");
    } catch (e) {
      fail(e, "Falha ao exportar");
    }
  };

  const exportReport = async () => {
    const md = [
      `# Relatório financeiro · ${monthLabel(from)} a ${monthLabel(month)}`,
      "",
      "Valores calculados a partir das movimentações registradas no Psyché (realizadas). Compras no cartão contam no mês da fatura; transferências e pagamentos de fatura não são receita nem despesa; estornos reduzem a despesa.",
      "",
      "| Mês | Receitas | Despesas líquidas | Resultado |",
      "|---|---:|---:|---:|",
      ...months.map((m) => {
        const t = totals.get(m);
        return `| ${monthLabel(m)} | ${formatMoney(t?.income ?? 0)} | ${formatMoney(t?.netExpense ?? 0)} | ${formatMoney(t?.result ?? 0)} |`;
      }),
      `| **Total** | **${formatMoney(sumOf("income"))}** | **${formatMoney(sumOf("netExpense"))}** | **${formatMoney(sumOf("result"))}** |`,
      "",
      "## Despesas por categoria",
      "",
      "| Categoria | Valor | % |",
      "|---|---:|---:|",
      ...cats.map((c) => `| ${refs.catName(c.categoryId)} | ${formatMoney(c.total)} | ${sumOf("netExpense") ? Math.round((c.total / sumOf("netExpense")) * 100) : 0}% |`),
      "",
      `Gerado em ${new Date().toLocaleString("pt-BR")}.`,
    ].join("\n");
    try {
      const path = await native.saveTextFile(`relatorio-${from}-a-${month}.md`, md, "Markdown", "md");
      if (path) toast("Relatório salvo.", "ok");
    } catch (e) {
      fail(e, "Falha ao salvar");
    }
  };

  const undo = async (id: string, name: string, count: number) => {
    if (!(await confirm({ title: `Desfazer importação de “${name}”?`, body: `${count} movimentações desse arquivo serão removidas.`, confirmLabel: "Desfazer", danger: true }))) return;
    try {
      const n = await undoImport(id);
      toast(`${n} movimentações removidas.`);
    } catch (e) {
      fail(e);
    }
  };

  const committedByMonth = new Map<string, number>();
  for (const t of futureCommitted) committedByMonth.set(t.refMonth, (committedByMonth.get(t.refMonth) ?? 0) + t.amount);

  return (
    <>
      <PeriodBar
        month={month}
        size={size}
        onChange={(m, s) => {
          setMonth(m);
          setSize(s);
        }}
      />

      <div className="mc-grid">
        <section className="mc-panel span-2">
          <header>
            <h3>Resumo por mês</h3>
          </header>
          <Exportable name="Resumo por mês">
          <table className="ledger">
            <thead>
              <tr>
                <th>Mês</th>
                <th className="num">Receitas</th>
                <th className="num">Despesas</th>
                <th className="num">Estornos</th>
                <th className="num">Resultado</th>
                <th className="num">Comprometido</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => {
                const t = totals.get(m);
                return (
                  <tr key={m} className="static">
                    <td>{monthLabel(m)}</td>
                    <td className="num mono">{formatMoney(t?.income ?? 0)}</td>
                    <td className="num mono">{formatMoney(t?.expense ?? 0)}</td>
                    <td className="num mono">{formatMoney(t?.refunds ?? 0)}</td>
                    <td className="num mono">{formatMoney(t?.result ?? 0)}</td>
                    <td className="num mono">{t?.income ? `${Math.round((t.netExpense / t.income) * 100)}%` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num">{formatMoney(sumOf("income"))}</td>
                <td className="num">{formatMoney(sumOf("netExpense") + sumOf("refunds"))}</td>
                <td className="num">{formatMoney(sumOf("refunds"))}</td>
                <td className="num">{formatMoney(sumOf("result"))}</td>
                <td />
              </tr>
            </tfoot>
          </table>
          </Exportable>
        </section>

        <section className="mc-panel">
          <header>
            <h3>Despesas por categoria</h3>
          </header>
          {cats.length === 0 && <Empty inline>Sem despesas no período.</Empty>}
          {cats.map((c) => (
            <div key={c.categoryId ?? "none"} className="ledger-row static">
              <span className="t">{refs.catName(c.categoryId)}</span>
              <span className="muted small">{c.count}×</span>
              <span className="amount">{formatMoney(c.total)}</span>
            </div>
          ))}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Receitas por categoria</h3>
          </header>
          {inc.length === 0 && <Empty inline>Sem receitas no período.</Empty>}
          {inc.map((c) => (
            <div key={c.categoryId ?? "none"} className="ledger-row static">
              <span className="t">{refs.catName(c.categoryId)}</span>
              <span className="amount">{formatMoney(c.total)}</span>
            </div>
          ))}
          {byCard.length > 0 && (
            <>
              <div className="mini-head" style={{ marginTop: 14 }}>
                Gasto por meio
              </div>
              {byCard.map((c) => (
                <div key={c.cardId ?? "acc"} className="ledger-row static">
                  <span className="t">{c.cardId ? refs.allCards.find((x) => x.id === c.cardId)?.name : "Contas (débito, Pix, dinheiro…)"}</span>
                  <span className="amount">{formatMoney(c.total)}</span>
                </div>
              ))}
            </>
          )}
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Próximos meses</h3>
            <span className="muted small">compromissos já registrados + estimativa</span>
          </header>
          <Exportable name="Próximos meses">
          <table className="ledger">
            <thead>
              <tr>
                <th>Mês</th>
                <th className="num">Parcelas e previstas já registradas</th>
                <th className="num">Receitas previstas</th>
                <th className="num">Estimativa de despesas</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 6 }, (_, i) => addMonths(currentMonth(), i + 1)).map((m) => (
                <tr key={m} className="static">
                  <td>{monthLabel(m)}</td>
                  <td className="num mono">{formatMoney(committedByMonth.get(m) ?? 0)}</td>
                  <td className="num mono">{formatMoney((future?.get(m)?.plannedIncome ?? 0) + (future?.get(m)?.income ?? 0))}</td>
                  <td className="num mono faint">{average != null ? `≈ ${formatMoney(average)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </Exportable>
          <p className="muted small">
            {average != null
              ? `A estimativa é a média simples das despesas líquidas de ${full.map((m) => monthLabel(m, "short")).join(", ")}. É uma projeção, não uma previsão garantida.`
              : "A estimativa aparece quando houver ao menos 3 meses completos com movimentações registradas."}
          </p>
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Exportar</h3>
          </header>
          <div className="filters">
            <select className="select compact" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">Todas as contas e cartões</option>
              {refs.allAccounts.map((a) => (
                <option key={a.id} value={`acc:${a.id}`}>
                  {a.name}
                </option>
              ))}
              {refs.allCards.map((c) => (
                <option key={c.id} value={`card:${c.id}`}>
                  💳 {c.name}
                </option>
              ))}
            </select>
            <select className="select compact" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas as categorias</option>
              {refs.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span className="grow" />
            <button className="btn small" onClick={exportCsv}>
              <Download /> Movimentações (CSV)
            </button>
            <button className="btn small" onClick={exportReport}>
              <FileText /> Relatório do período (Markdown)
            </button>
          </div>
          <p className="muted small">O CSV usa ponto e vírgula e vírgula decimal (abre direto no Excel em português). O período é o selecionado acima.</p>
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Importações</h3>
          </header>
          {imports.length === 0 && <Empty inline>Nenhum arquivo importado ainda.</Empty>}
          {imports.map((i) => (
            <div key={i.id} className={`ledger-row static ${i.undoneAt ? "planned" : ""}`}>
              <span className="d">{formatDateBr(isoToLocalDate(i.createdAt)).slice(0, 5)}</span>
              <span className="t">
                {i.fileName} <span className="badge">{i.format.toUpperCase()}</span>
                <span className="muted small">
                  {" "}
                  · {i.importedCount} importadas{i.skippedCount ? `, ${i.skippedCount} deixadas de fora` : ""}
                  {i.undoneAt ? " · desfeita" : ""}
                </span>
              </span>
              {i.storedPath && (
                <button className="btn ghost small" onClick={() => native.openAttachment(i.storedPath!).catch(fail)}>
                  Abrir original
                </button>
              )}
              {!i.undoneAt && i.importedCount > 0 && (
                <button className="btn ghost small" onClick={() => undo(i.id, i.fileName, i.importedCount)}>
                  <Undo2 /> Desfazer
                </button>
              )}
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
