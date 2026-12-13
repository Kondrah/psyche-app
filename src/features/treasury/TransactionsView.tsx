import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDownUp, CheckCircle2, Circle, FileInput, Paperclip, Search } from "lucide-react";
import { listTransactions, setTransactionStatus, TxFilter } from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { addMonths, currentMonth, monthLabel, TX_KIND_LABEL, TxKind } from "../../lib/finance";
import { formatMoney } from "../../lib/money";
import { useFeedback } from "../../state/feedback";
import { Empty, ErrorBox, Loading } from "../../components/ui/States";
import { useTreasury } from "./TreasuryPage";
import { formatDateBr, PeriodBar, RangeSize, SignedAmount, txDirection, useFinRefs } from "./shared";

type Order = NonNullable<TxFilter["order"]>;

/** Livro de movimentações: filtros, busca, ordenação e totais do recorte. */
export function TransactionsView() {
  const refs = useFinRefs();
  const { editTx, newTx } = useTreasury();
  const { fail } = useFeedback();
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? currentMonth();
  const fromParam = params.get("from");
  const size = (fromParam ? Math.min(12, monthsBetween(fromParam, month) + 1) : Number(params.get("size") ?? 1)) as RangeSize;
  const from = fromParam ?? addMonths(month, -(size - 1));
  const [text, setText] = useState("");
  const [order, setOrder] = useState<Order>("date_desc");
  const kind = (params.get("kind") as TxKind | null) ?? undefined;
  const category = params.get("category") ?? undefined;
  const source = params.get("source") ?? undefined;
  const status = (params.get("status") as TxFilter["status"] | null) ?? undefined;

  // Atalho vindo da busca global: abre a movimentação pedida.
  const txParam = params.get("tx");
  useEffect(() => {
    if (txParam) {
      editTx(txParam);
      params.delete("tx");
      setParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txParam]);

  const setParam = (k: string, v: string | undefined) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  const filter: TxFilter = {
    fromMonth: from,
    toMonth: month,
    kinds: kind ? [kind] : undefined,
    categoryId: category,
    accountId: source?.startsWith("acc:") ? source.slice(4) : undefined,
    cardId: source?.startsWith("card:") ? source.slice(5) : undefined,
    status,
    text,
    order,
  };
  const q = useQuery(() => listTransactions(filter), [JSON.stringify(filter)], ["finance"]);
  const rows = q.data ?? [];

  const totals = useMemo(() => {
    let inn = 0;
    let out = 0;
    for (const t of rows) {
      if (t.kind === "income" || t.kind === "refund") inn += t.amount;
      else if (t.kind === "expense") out += t.amount;
    }
    return { inn, out };
  }, [rows]);

  const sortBy = (col: "date" | "amount") =>
    setOrder((o) => (col === "date" ? (o === "date_desc" ? "date_asc" : "date_desc") : o === "amount_desc" ? "amount_asc" : "amount_desc"));

  return (
    <>
      <PeriodBar
        month={month}
        size={size}
        onChange={(m, s) => {
          const p = new URLSearchParams(params);
          p.set("month", m);
          p.set("size", String(s));
          p.delete("from");
          setParams(p, { replace: true });
        }}
      />
      <div className="filters">
        <label className="search-inline">
          <Search />
          <input placeholder="Buscar descrição ou observação" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <select className="select compact" value={kind ?? ""} onChange={(e) => setParam("kind", e.target.value || undefined)}>
          <option value="">Todos os tipos</option>
          {(Object.keys(TX_KIND_LABEL) as TxKind[]).map((k) => (
            <option key={k} value={k}>
              {TX_KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <select className="select compact" value={category ?? ""} onChange={(e) => setParam("category", e.target.value || undefined)}>
          <option value="">Todas as categorias</option>
          <option value="none">Sem categoria</option>
          {refs.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.kind === "income" ? "↑ " : ""}
              {c.name}
            </option>
          ))}
        </select>
        <select className="select compact" value={source ?? ""} onChange={(e) => setParam("source", e.target.value || undefined)}>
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
        <select className="select compact" value={status ?? ""} onChange={(e) => setParam("status", e.target.value || undefined)}>
          <option value="">Realizadas e previstas</option>
          <option value="cleared">Só realizadas</option>
          <option value="planned">Só previstas</option>
        </select>
      </div>

      {q.error && <ErrorBox error={q.error} onRetry={q.reload} />}
      {q.loading && !q.data && <Loading />}
      {!q.loading && rows.length === 0 && (
        <Empty title={text || kind || category || source || status ? "Nada corresponde aos filtros." : `Nenhuma movimentação em ${monthLabel(month)}.`}>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => newTx()}>
            Registrar movimentação
          </button>
        </Empty>
      )}
      {rows.length > 0 && (
        <table className="ledger">
          <thead>
            <tr>
              <th style={{ width: 28 }} aria-label="Situação" />
              <th style={{ width: 92 }}>
                <button onClick={() => sortBy("date")}>
                  Data <ArrowDownUp size={11} />
                </button>
              </th>
              <th>Descrição</th>
              <th>Categoria</th>
              <th>Conta / cartão</th>
              <th className="num">
                <button onClick={() => sortBy("amount")}>
                  Valor <ArrowDownUp size={11} />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} onClick={() => editTx(t.id)} className={t.status === "planned" ? "planned" : ""}>
                <td>
                  <button
                    className="icon-btn small"
                    title={t.status === "planned" ? "Prevista. Clique para marcar como realizada" : "Realizada. Clique para marcar como prevista"}
                    onClick={(e) => {
                      e.stopPropagation();
                      setTransactionStatus(t.id, t.status === "planned" ? "cleared" : "planned").catch(fail);
                    }}
                  >
                    {t.status === "planned" ? <Circle /> : <CheckCircle2 />}
                  </button>
                </td>
                <td className="mono">{formatDateBr(t.date)}</td>
                <td>
                  <span className="desc">{t.description || <span className="muted">Sem descrição</span>}</span>
                  {t.installmentTotal && <span className="badge">{t.installmentNo}/{t.installmentTotal}</span>}
                  {t.kind !== "expense" && t.kind !== "income" && <span className="badge">{TX_KIND_LABEL[t.kind]}</span>}
                  {t.status === "planned" && <span className="badge">prevista</span>}
                  {t.importId && <FileInput size={12} className="faint" aria-label="Importada" />}
                  {t.attachmentId && <Paperclip size={12} className="faint" aria-label="Com comprovante" />}
                </td>
                <td className="muted">{t.kind === "transfer" || t.kind === "card_payment" ? "—" : refs.catName(t.categoryId)}</td>
                <td className="muted">
                  {refs.sourceName(t)}
                  {t.cardId && t.statement && t.kind !== "card_payment" && <span className="faint"> · fatura {monthLabel(t.statement, "short")}</span>}
                </td>
                <td className="num">
                  <SignedAmount cents={t.amount} direction={txDirection(t)} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>
                {rows.length} movimentações · entradas e estornos {formatMoney(totals.inn)} · despesas {formatMoney(totals.out)}
              </td>
              <td className="num">
                <SignedAmount cents={totals.inn - totals.out} direction={totals.inn - totals.out >= 0 ? "in" : "out"} />
              </td>
            </tr>
          </tfoot>
        </table>
      )}
    </>
  );
}

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return Math.max(0, (by - ay) * 12 + (bm - am));
}
