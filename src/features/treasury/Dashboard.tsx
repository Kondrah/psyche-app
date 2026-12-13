import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CreditCard, Landmark, Pencil, Upload } from "lucide-react";
import {
  accountBalances,
  availableUntilMonthEnd,
  balanceSeries,
  cashFlow,
  cardStatements,
  categoryTotals,
  listTransactions,
  monthlyTotals,
  monthsWithData,
  upcoming,
} from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { today } from "../../lib/dates";
import { addMonths, currentMonth, monthLabel } from "../../lib/finance";
import { formatMoney } from "../../lib/money";
import { BarList, GroupedColumns, LineSeries } from "../../components/charts/Charts";
import { Empty } from "../../components/ui/States";
import { useTreasury } from "./TreasuryPage";
import { useBtc } from "./btc";
import { BalanceDialog } from "./BalanceDialog";
import { changeText, formatDateBr, PeriodBar, RangeSize, SignedAmount, StatTile, STATEMENT_STATE_LABEL, useFinRefs } from "./shared";

export function Dashboard() {
  const refs = useFinRefs();
  const navigate = useNavigate();
  const btc = useBtc();
  const [editBalance, setEditBalance] = useState(false);
  const { newTx, editTx, importFile } = useTreasury();
  const [month, setMonth] = useState(currentMonth());
  const [size, setSize] = useState<RangeSize>(1);
  const from = addMonths(month, -(size - 1));
  const prevTo = addMonths(from, -1);
  const prevFrom = addMonths(prevTo, -(size - 1));
  const chartFrom = addMonths(month, -11);

  const { data: totals } = useQuery(() => monthlyTotals(prevFrom < chartFrom ? prevFrom : chartFrom, month), [month, size], ["finance"]);
  const { data: cats = [] } = useQuery(() => categoryTotals(from, month), [from, month], ["finance"]);
  const { data: prevCats = [] } = useQuery(() => categoryTotals(prevFrom, prevTo), [prevFrom, prevTo], ["finance"]);
  const { data: balances } = useQuery(accountBalances, [], ["finance"]);
  const { data: series = [] } = useQuery(() => balanceSeries(chartFrom, month), [month], ["finance"]);
  const { data: next = [] } = useQuery(() => upcoming(45), [], ["finance"]);
  const { data: top = [] } = useQuery(
    () => listTransactions({ fromMonth: from, toMonth: month, kinds: ["expense"], status: "cleared", order: "amount_desc", limit: 6 }),
    [from, month],
    ["finance"],
  );
  const { data: dataMonths = [] } = useQuery(monthsWithData, [], ["finance"]);
  // Caixa no período exibido (datas reais de entrada e saída) e o disponível do mês corrente.
  const lastDay = (m: string) => {
    const [y, mm] = m.split("-").map(Number);
    return `${m}-${String(new Date(y, mm, 0).getDate()).padStart(2, "0")}`;
  };
  const { data: cash } = useQuery(() => cashFlow(`${from}-01`, lastDay(month)), [from, month], ["finance"]);
  const { data: avail } = useQuery(() => availableUntilMonthEnd(), [], ["finance"]);
  const { data: statements = [] } = useQuery(
    async () => Promise.all(refs.cards.map(async (c) => ({ card: c, list: await cardStatements(c) }))),
    [refs.cards.map((c) => c.id).join()],
    ["finance"],
  );

  if (!refs.loaded) return null;

  if (refs.accounts.length === 0 && refs.cards.length === 0) {
    return (
      <div className="mc-start">
        <div className="mc-start-title">O tesouro começa vazio.</div>
        <p>
          Todos os números aqui serão calculados a partir do que você registrar ou importar. Nada é estimado sem dados e nada sai deste
          computador.
        </p>
        <ol>
          <li>
            <b>Cadastre uma conta</b> (corrente, poupança, dinheiro) com o saldo de hoje.
          </li>
          <li>
            <b>Cadastre seus cartões</b> com o dia de fechamento e de vencimento, para que cada compra caia na fatura certa.
          </li>
          <li>
            <b>Registre ou importe</b> movimentações: CSV, OFX, XLSX ou PDF de fatura com texto.
          </li>
        </ol>
        <div className="mc-start-actions">
          <button className="btn primary" onClick={() => navigate("/tesouro/contas?nova=1")}>
            <Landmark /> Cadastrar conta
          </button>
          <button className="btn" onClick={() => navigate("/tesouro/cartoes?novo=1")}>
            <CreditCard /> Cadastrar cartão
          </button>
        </div>
      </div>
    );
  }

  const sum = (a: string, b: string) => {
    const out = { income: 0, netExpense: 0, plannedIncome: 0, plannedExpense: 0 };
    for (let m = a; m <= b; m = addMonths(m, 1)) {
      const t = totals?.get(m);
      if (!t) continue;
      out.income += t.income;
      out.netExpense += t.netExpense;
      out.plannedIncome += t.plannedIncome;
      out.plannedExpense += t.plannedExpense;
    }
    return out;
  };
  const cur = sum(from, month);
  const prev = sum(prevFrom, prevTo);
  const result = cur.income - cur.netExpense;
  const committed = cur.income > 0 ? (cur.netExpense / cur.income) * 100 : null;
  const totalBalance = balances ? [...balances.values()].reduce((s, b) => s + b.current, 0) : 0;
  const projected = balances ? [...balances.values()].reduce((s, b) => s + b.projected, 0) : 0;
  const hasData = dataMonths.length > 0;
  const isCurrent = month === currentMonth();
  const chartMonths = Array.from({ length: 12 }, (_, i) => addMonths(chartFrom, i));
  const prevByCat = new Map(prevCats.map((c) => [c.categoryId, c.total]));
  const grew = cats
    .map((c) => ({ ...c, prev: prevByCat.get(c.categoryId) ?? 0 }))
    .filter((c) => c.prev > 0 && c.total > c.prev)
    .sort((a, b) => b.total - b.prev - (a.total - a.prev))
    .slice(0, 3);
  const goMovs = (params: Record<string, string>) => navigate(`/tesouro/movimentacoes?${new URLSearchParams(params)}`);
  const pay = next.filter((n) => n.direction === "out");
  const receive = next.filter((n) => n.direction === "in");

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

      {/* Um número responde à pergunta do dia a dia; os demais apoiam; o detalhe contábil fica recolhido. */}
      <div className="fin-hero">
        {isCurrent && avail ? (
          <div className="fin-hero-main" title="Estimativa a partir dos registros: saldo atual das contas, mais receitas previstas, menos contas previstas e faturas que vencem até o último dia do mês (inclusive atrasadas).">
            <div className="stat-label">Disponível até o fim do mês</div>
            <div className="fin-hero-value">
              <SignedAmount cents={avail.available} direction={avail.available >= 0 ? "in" : "out"} />
            </div>
            <div className="stat-sub">
              saldo {formatMoney(avail.balance)}
              {avail.incoming ? ` + ${formatMoney(avail.incoming)} a receber` : ""}
              {avail.outgoing ? ` − ${formatMoney(avail.outgoing)} a pagar` : ""}
            </div>
          </div>
        ) : (
          <div className="fin-hero-main" title="Receitas menos despesas do período. Cada compra no cartão conta no mês da fatura.">
            <div className="stat-label">{result >= 0 ? "Sobrou no período" : "Faltou no período"}</div>
            <div className="fin-hero-value">
              <SignedAmount cents={result} direction={result >= 0 ? "in" : "out"} />
            </div>
            <div className="stat-sub">receitas menos despesas</div>
          </div>
        )}
        <div className="stats fin-hero-side">
          <StatTile
            label={<>Saldo nas contas {btc.switcher}</>}
            value={
              <>
                {btc.format(totalBalance)}{" "}
                {refs.allAccounts.length > 0 && (
                  <button className="icon-btn small" title="Editar o saldo" aria-label="Editar o saldo" onClick={() => setEditBalance(true)}>
                    <Pencil />
                  </button>
                )}
              </>
            }
            sub={btc.note || (projected !== totalBalance ? `previsto: ${formatMoney(projected)}` : "pelos registros")}
            hint="Soma dos saldos iniciais e das movimentações realizadas até hoje. Não é o saldo confirmado pelo banco."
          />
          <StatTile
            label="Receitas"
            value={formatMoney(cur.income)}
            sub={cur.plannedIncome ? `+ ${formatMoney(cur.plannedIncome)} previstas` : changeText(cur.income, prev.income)}
          />
          <StatTile
            label="Despesas"
            value={formatMoney(cur.netExpense)}
            sub={cur.plannedExpense ? `+ ${formatMoney(cur.plannedExpense)} previstas` : changeText(cur.netExpense, prev.netExpense, true)}
            hint="Despesas realizadas menos estornos e reembolsos. Compras no cartão contam no mês da fatura; pagamentos de fatura e transferências não contam."
          />
        </div>
      </div>
      <details className="fin-more">
        <summary>Mais indicadores</summary>
        <div className="stats stats-cash">
          <StatTile
            label={result >= 0 ? "Sobrou no período" : "Faltou no período"}
            value={<SignedAmount cents={result} direction={result >= 0 ? "in" : "out"} />}
            sub={committed != null ? `${committed.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% das receitas foram gastos` : "receitas menos despesas"}
            hint="Competência: cada compra no cartão conta no mês da fatura, não no dia em que o dinheiro sai da conta."
          />
          <StatTile
            label="Entrou e saiu das contas"
            value={cash ? <SignedAmount cents={cash.net} direction={cash.net >= 0 ? "in" : "out"} /> : "…"}
            sub={cash ? `entrou ${formatMoney(cash.inflow)} · saiu ${formatMoney(cash.outflow)}` : ""}
            hint="Caixa: quanto o dinheiro nas contas mudou, pela data em que entrou ou saiu. Compras no cartão só contam quando a fatura é paga; transferências entre suas contas se anulam."
          />
        </div>
      </details>

      {!hasData && (
        <div className="callout-soft">
          Ainda não há movimentações realizadas. Registre a primeira em <b>Nova movimentação</b> ou{" "}
          <button className="link" onClick={importFile}>
            <Upload size={13} /> importe um extrato
          </button>
          .
        </div>
      )}

      <div className="mc-grid">
        <section className="mc-panel span-2">
          <header>
            <h3>Receitas × despesas</h3>
            <span className="muted small">últimos 12 meses · clique num mês para ver as movimentações</span>
          </header>
          <GroupedColumns
            series={[
              { key: "in", label: "Receitas", color: "var(--viz-in)" },
              { key: "out", label: "Despesas líquidas", color: "var(--viz-out)" },
            ]}
            data={chartMonths.map((m) => ({ key: m, label: monthLabel(m, "short").slice(0, 3), values: [totals?.get(m)?.income ?? 0, Math.max(0, totals?.get(m)?.netExpense ?? 0)] }))}
            onSelect={(m) => goMovs({ month: m })}
          />
        </section>

        <section className="mc-panel">
          <header>
            <h3>Despesas por categoria</h3>
            <span className="muted small">{size === 1 ? monthLabel(month) : `${size} meses`}</span>
          </header>
          {cats.length === 0 ? (
            <Empty inline>Sem despesas realizadas no período.</Empty>
          ) : (
            <BarList
              rows={cats.slice(0, 8).map((c) => ({
                key: c.categoryId ?? "none",
                label: refs.catName(c.categoryId),
                value: c.total,
                note: cur.netExpense > 0 ? `${Math.round((c.total / cur.netExpense) * 100)}%` : undefined,
              }))}
              onSelect={(k) => goMovs({ from, month, category: k })}
            />
          )}
          {grew.length > 0 && (
            <p className="muted small" style={{ marginTop: 10 }}>
              Cresceram frente ao período anterior: {grew.map((g) => `${refs.catName(g.categoryId)} (+${formatMoney(g.total - g.prev)})`).join(", ")}.
            </p>
          )}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Contas a pagar e a receber</h3>
            <span className="muted small">próximos 45 dias</span>
          </header>
          {next.length === 0 && <Empty inline>Nenhuma previsão nem fatura em aberto.</Empty>}
          {pay.length > 0 && <div className="mini-head">A pagar · {formatMoney(pay.reduce((s, n) => s + n.amount, 0))}</div>}
          {pay.slice(0, 7).map((n) => (
            <button
              key={n.key}
              className={`ledger-row ${n.date < today() ? "late" : ""}`}
              onClick={() => (n.txId ? editTx(n.txId) : navigate(`/tesouro/cartoes?card=${n.cardId}&fatura=${n.statement}`))}
            >
              <span className="d">{formatDateBr(n.date).slice(0, 5)}</span>
              <span className="t">{n.label}</span>
              <SignedAmount cents={n.amount} direction="out" />
            </button>
          ))}
          {receive.length > 0 && <div className="mini-head">A receber · {formatMoney(receive.reduce((s, n) => s + n.amount, 0))}</div>}
          {receive.slice(0, 5).map((n) => (
            <button key={n.key} className="ledger-row" onClick={() => n.txId && editTx(n.txId)}>
              <span className="d">{formatDateBr(n.date).slice(0, 5)}</span>
              <span className="t">{n.label}</span>
              <SignedAmount cents={n.amount} direction="in" />
            </button>
          ))}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Faturas de cartão</h3>
          </header>
          {refs.cards.length === 0 && (
            <Empty inline>
              Nenhum cartão.{" "}
              <button className="link" onClick={() => navigate("/tesouro/cartoes?novo=1")}>
                Cadastrar
              </button>
            </Empty>
          )}
          {statements.map(({ card, list }) => {
            const open = list.filter((s) => s.state !== "paid" || s.statement >= currentMonth()).slice(-2).reverse();
            return open.map((s) => (
              <button key={card.id + s.statement} className="ledger-row" onClick={() => navigate(`/tesouro/cartoes?card=${card.id}&fatura=${s.statement}`)}>
                <span className="d">{formatDateBr(s.due).slice(0, 5)}</span>
                <span className="t">
                  {card.name} · {monthLabel(s.statement, "short")} <span className={`badge st-${s.state}`}>{STATEMENT_STATE_LABEL[s.state]}</span>
                </span>
                <span className="amount">{formatMoney(s.total)}</span>
              </button>
            ));
          })}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Maiores despesas</h3>
          </header>
          {top.length === 0 && <Empty inline>Sem despesas no período.</Empty>}
          {top.map((t) => (
            <button key={t.id} className="ledger-row" onClick={() => editTx(t.id)}>
              <span className="d">{formatDateBr(t.date).slice(0, 5)}</span>
              <span className="t">
                {t.description || "Sem descrição"} <span className="muted">· {refs.catName(t.categoryId)}</span>
              </span>
              <SignedAmount cents={t.amount} direction="out" />
            </button>
          ))}
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Evolução do saldo registrado</h3>
            <span className="muted small">soma das contas ao fim de cada mês, a partir dos registros</span>
          </header>
          <LineSeries label="Saldo registrado por mês" data={series.map((s) => ({ key: s.month, label: monthLabel(s.month, "short"), value: s.balance }))} />
        </section>
      </div>

      <p className="criteria">
        Critérios: valores em centavos, somente movimentações realizadas (as previstas aparecem à parte). Compras no cartão contam no mês da
        fatura; pagamentos de fatura e transferências entre contas não são receita nem despesa; estornos reduzem a despesa da categoria.{" "}
        <button className="link" onClick={() => newTx()}>
          Registrar movimentação
        </button>
      </p>
      {btc.dialog}
      {editBalance && <BalanceDialog onClose={() => setEditBalance(false)} />}
    </>
  );
}
