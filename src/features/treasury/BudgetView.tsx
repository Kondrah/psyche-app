import { Exportable } from "../../components/ui/Exportable";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Repeat, Square } from "lucide-react";
import { categoryTotals, copyBudgets, getBudgets, listRecurrences, previousBudgetMonth, setBudget, stopRecurrence } from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { currentMonth, monthLabel } from "../../lib/finance";
import { formatMoney } from "../../lib/money";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { MoneyInput, PeriodBar, useFinRefs } from "./shared";

const FREQ = { weekly: "semanal", monthly: "mensal", yearly: "anual" } as const;

/** Orçamento mensal por categoria: limite, gasto real (líquido de estornos) e quanto resta. */
export function BudgetView() {
  const refs = useFinRefs();
  const navigate = useNavigate();
  const { fail, toast, confirm } = useFeedback();
  const [month, setMonth] = useState(currentMonth());
  const { data: budgets = new Map<string, number>() } = useQuery(() => getBudgets(month), [month], ["finance"]);
  const { data: spent = [] } = useQuery(() => categoryTotals(month, month, "expense", { includePlanned: true }), [month], ["finance"]);
  const { data: prevMonth = null } = useQuery(() => previousBudgetMonth(month), [month], ["finance"]);
  const { data: recs = [] } = useQuery(listRecurrences, [], ["finance"]);
  const spentBy = new Map(spent.map((s) => [s.categoryId, s.total]));
  const cats = refs.categories.filter((c) => c.kind === "expense");
  const totalLimit = [...budgets.values()].reduce((a, b) => a + b, 0);
  const totalSpentBudgeted = cats.filter((c) => budgets.has(c.id)).reduce((s, c) => s + (spentBy.get(c.id) ?? 0), 0);
  const over = cats.filter((c) => budgets.has(c.id) && (spentBy.get(c.id) ?? 0) > budgets.get(c.id)!);

  const copy = async () => {
    if (!prevMonth) return;
    try {
      const n = await copyBudgets(prevMonth, month);
      toast(n ? `${n} limites copiados de ${monthLabel(prevMonth)}.` : "Todos os limites já estavam definidos.", "ok");
    } catch (e) {
      fail(e);
    }
  };

  return (
    <>
      <PeriodBar month={month} size={1} sizes={[1]} onChange={(m) => setMonth(m)}>
        {prevMonth && (
          <button className="btn ghost small" onClick={copy} title="Copia os limites sem sobrescrever os já definidos neste mês">
            <Copy /> Copiar limites de {monthLabel(prevMonth, "short")}
          </button>
        )}
      </PeriodBar>

      <div className="stats compact">
        <div className="stat">
          <div className="stat-label">Orçado</div>
          <div className="stat-value">{formatMoney(totalLimit)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Gasto nas categorias orçadas</div>
          <div className="stat-value">{formatMoney(totalSpentBudgeted)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Resta</div>
          <div className="stat-value">{formatMoney(totalLimit - totalSpentBudgeted)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Acima do limite</div>
          <div className="stat-value">{over.length ? `${over.length} ${over.length === 1 ? "categoria" : "categorias"}` : "nenhuma"}</div>
        </div>
      </div>
      <p className="muted small">Gasto inclui despesas realizadas e previstas do mês, menos estornos. Deixe o limite vazio para não orçar a categoria.</p>

      <Exportable name={`Orçamento ${month}`}>
      <table className="ledger budget">
        <thead>
          <tr>
            <th>Categoria</th>
            <th style={{ width: 170 }}>Limite</th>
            <th>Consumo</th>
            <th className="num">Gasto</th>
            <th className="num">Resta</th>
          </tr>
        </thead>
        <tbody>
          {cats.map((c) => {
            const limit = budgets.get(c.id);
            const s = spentBy.get(c.id) ?? 0;
            const pct = limit ? (s / limit) * 100 : null;
            return (
              <tr key={c.id} className="static">
                <td>
                  <button className="link" onClick={() => navigate(`/tesouro/movimentacoes?month=${month}&category=${c.id}`)}>
                    {c.name}
                  </button>
                </td>
                <td>
                  <MoneyInput
                    key={`${month}:${c.id}:${limit ?? ""}`}
                    value={limit ?? null}
                    placeholder="—"
                    onChange={() => undefined}
                    onCommit={(v) => {
                      if (v === (limit ?? null)) return;
                      setBudget(month, c.id, v).catch(fail);
                    }}
                  />
                </td>
                <td>
                  {pct != null ? (
                    <div className={`progress ${pct > 100 ? "over" : ""}`} title={`${Math.round(pct)}%`}>
                      <div style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  ) : (
                    <span className="faint small">sem limite</span>
                  )}
                </td>
                <td className="num mono">{s ? formatMoney(s) : "—"}</td>
                <td className={`num mono ${limit != null && s > limit ? "over-text" : ""}`}>
                  {limit != null ? (s > limit ? `excedeu ${formatMoney(s - limit)}` : formatMoney(limit - s)) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </Exportable>

      <div className="section-sub">
        <Repeat size={13} /> Movimentações recorrentes
      </div>
      {recs.length === 0 ? (
        <Empty inline>Nenhuma. Ao registrar uma movimentação, escolha “Repetir” para criar uma (aluguel, assinatura, salário).</Empty>
      ) : (
        <table className="ledger">
          <tbody>
            {recs.map((r) => (
              <tr key={r.id} className={`static ${r.active ? "" : "planned"}`}>
                <td>{r.description}</td>
                <td className="muted">
                  {FREQ[r.frequency]} desde {r.startDate.split("-").reverse().join("/")}
                  {r.endDate ? ` até ${r.endDate.split("-").reverse().join("/")}` : ""}
                </td>
                <td className="muted">{r.kind === "income" ? "receita" : r.kind === "transfer" ? "transferência" : refs.catName(r.categoryId)}</td>
                <td className="num mono">{formatMoney(r.amount)}</td>
                <td style={{ width: 120 }}>
                  {r.active ? (
                    <button
                      className="btn ghost small"
                      onClick={async () => {
                        if (await confirm({ title: `Encerrar “${r.description}”?`, body: "As ocorrências previstas futuras serão removidas; as já registradas permanecem.", confirmLabel: "Encerrar" }))
                          stopRecurrence(r.id).catch(fail);
                      }}
                    >
                      <Square /> Encerrar
                    </button>
                  ) : (
                    <span className="faint small">encerrada</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
