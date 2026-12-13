import { Exportable } from "../../components/ui/Exportable";
import { useState } from "react";
import { Archive, Minus, Pencil, Plus } from "lucide-react";
import {
  archiveAsset,
  archiveGoal,
  Asset,
  createAsset,
  getGivingConfig,
  givingSeries,
  Goal,
  listAssets,
  listGoals,
  moveGoal,
  netWorthSeries,
  saveGoal,
  setAssetValue,
  setGivingConfig,
} from "../../db/repositories/wealth";
import { LineSeries } from "../../components/charts/Charts";
import { listRecurrences, listTransactions } from "../../db/repositories/finance";
import { annualCost, detectSubscriptions } from "../../lib/subscriptions";
import { addMonths, monthLabel } from "../../lib/finance";
import { today } from "../../lib/dates";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { MoneyInput, useFinRefs } from "./shared";
import { useBtc } from "./btc";

/** Patrimônio: caixinhas, patrimônio líquido, dízimo e esmola, assinaturas. */
export function WealthView() {
  return (
    <div className="wealth">
      <GoalsSection />
      <NetWorthSection />
      <GivingSection />
      <SubscriptionsSection />
    </div>
  );
}

/* ───────────── a) Caixinhas ───────────── */

function GoalsSection() {
  const { fail, confirm } = useFeedback();
  const refs = useFinRefs();
  const { data: goals = [] } = useQuery(listGoals, [], ["finance"]);
  const [editing, setEditing] = useState<Partial<Goal> | null>(null);
  const [moving, setMoving] = useState<{ goal: Goal; sign: 1 | -1 } | null>(null);

  return (
    <section className="wealth-section">
      <h2 className="section-sub">
        Caixinhas e metas
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setEditing({})}>
          <Plus /> Caixinha
        </button>
      </h2>
      {goals.length === 0 && <p className="muted small">Uma caixinha guarda aportes à mão ou acompanha o saldo de uma conta (por exemplo, a poupança).</p>}
      <div className="goal-grid">
        {goals.map((g) => {
          const pct = Math.max(0, Math.min(100, (g.saved / g.target) * 100));
          const account = g.accountId ? refs.allAccounts.find((a) => a.id === g.accountId) : null;
          return (
            <article key={g.id} className="goal">
              <header>
                <span className="serif-title">{g.name}</span>
                <span className="grow" />
                <button className="icon-btn small" title="Editar" onClick={() => setEditing(g)}>
                  <Pencil />
                </button>
                <button
                  className="icon-btn small"
                  title="Arquivar"
                  onClick={async () => (await confirm({ title: "Arquivar caixinha?", body: g.name, confirmLabel: "Arquivar" })) && archiveGoal(g.id).catch(fail)}
                >
                  <Archive />
                </button>
              </header>
              <div className="num goal-amount">
                {formatMoney(g.saved)} <span className="muted">de {formatMoney(g.target)}</span>
              </div>
              <div className="progress" aria-label={`${Math.round(pct)}% da meta`}>
                <div style={{ width: `${pct}%` }} />
              </div>
              <p className="muted small">
                {Math.round(pct)}%{g.dueDate ? ` · até ${formatShortDate(g.dueDate)}` : ""}
                {account ? ` · saldo de ${account.name}` : ""}
              </p>
              {!g.accountId && (
                <div className="toolbar">
                  <button className="btn ghost small" onClick={() => setMoving({ goal: g, sign: 1 })}>
                    <Plus /> Guardar
                  </button>
                  <button className="btn ghost small" onClick={() => setMoving({ goal: g, sign: -1 })}>
                    <Minus /> Retirar
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {editing && <GoalDialog goal={editing} onClose={() => setEditing(null)} />}
      {moving && <MoveDialog {...moving} onClose={() => setMoving(null)} />}
    </section>
  );
}

function GoalDialog({ goal, onClose }: { goal: Partial<Goal>; onClose: () => void }) {
  const { fail } = useFeedback();
  const refs = useFinRefs();
  const [name, setName] = useState(goal.name ?? "");
  const [target, setTarget] = useState<number | null>(goal.target ?? null);
  const [accountId, setAccountId] = useState(goal.accountId ?? "");
  const [due, setDue] = useState(goal.dueDate ?? "");
  const save = () => saveGoal({ id: goal.id, name, target: target ?? 0, accountId: accountId || null, dueDate: due || null }).then(onClose, fail);
  return (
    <Modal
      title={goal.id ? "Editar caixinha" : "Nova caixinha"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <label>Nome</label>
        <input className="input" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Reserva de emergência" />
      </div>
      <div className="field">
        <label>Meta</label>
        <MoneyInput value={target} onChange={setTarget} />
      </div>
      <div className="field">
        <label>Acompanhar o saldo de uma conta (opcional)</label>
        <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">Não: guardar aportes à mão</option>
          {refs.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Prazo (opcional)</label>
        <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
    </Modal>
  );
}

function MoveDialog({ goal, sign, onClose }: { goal: Goal; sign: 1 | -1; onClose: () => void }) {
  const { fail } = useFeedback();
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const save = () => moveGoal(goal.id, sign * (amount ?? 0), note).then(onClose, fail);
  return (
    <Modal
      title={`${sign > 0 ? "Guardar em" : "Retirar de"} ${goal.name}`}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={save}>
            {sign > 0 ? "Guardar" : "Retirar"}
          </button>
        </>
      }
    >
      <div className="field">
        <label>Valor</label>
        <MoneyInput value={amount} onChange={setAmount} autoFocus />
      </div>
      <div className="field">
        <label>Nota (opcional)</label>
        <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

/* ───────────── b) Patrimônio líquido ───────────── */

function NetWorthSection() {
  const btc = useBtc();
  const { fail, confirm } = useFeedback();
  const to = today().slice(0, 7);
  const from = addMonths(to, -11);
  const { data: raw = [] } = useQuery(() => netWorthSeries(from, to), [from, to], ["finance"]);
  // Meses antes do primeiro registro não são "patrimônio zero": ficam de fora.
  const firstIdx = raw.findIndex((p) => p.accounts || p.cardDebt || p.assets || p.debts);
  const series = firstIdx < 0 ? [] : raw.slice(firstIdx);
  const { data: assets = [] } = useQuery(listAssets, [], ["finance"]);
  const [editing, setEditing] = useState<{ asset?: Asset; kind: "asset" | "debt" } | null>(null);
  const last = series[series.length - 1];

  return (
    <section className="wealth-section">
      {btc.dialog}
      <h2 className="section-sub">
        Patrimônio líquido {last && btc.switcher}
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setEditing({ kind: "asset" })}>
          <Plus /> Bem
        </button>
        <button className="btn ghost small" onClick={() => setEditing({ kind: "debt" })}>
          <Plus /> Dívida
        </button>
      </h2>
      {last && (
        <p className="serif-text">
          <span className="num goal-amount">{btc.format(last.net)}</span>
          <span className="muted small">
            {" "}
            = contas {formatMoney(last.accounts)} − cartões em aberto {formatMoney(last.cardDebt)} + bens {formatMoney(last.assets)} − dívidas {formatMoney(last.debts)}
          </span>
          {btc.on && (
            <span className="muted small">
              <br />
              {formatMoney(last.net)} · {btc.note}
            </span>
          )}
        </p>
      )}
      {series.length > 1 && <LineSeries label="Patrimônio líquido no fim de cada mês" data={series.map((p) => ({ key: p.month, label: monthLabel(p.month, "short"), value: p.net }))} />}
      <p className="faint small">Bens e dívidas valem pelo último valor que você informou. As caixinhas sem conta não somam: são destinações do dinheiro que já está nas contas.</p>
      {assets.length > 0 && (
        <Exportable name="Bens e dívidas">
        <table className="ledger">
          <thead>
            <tr>
              <th>Bem ou dívida</th>
              <th className="num">Valor</th>
              <th>Informado em</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {assets.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.name} <span className="muted small">{a.kind === "debt" ? "dívida" : "bem"}</span>
                </td>
                <td className="num">{formatMoney(a.kind === "debt" ? -a.value : a.value)}</td>
                <td className="muted">{a.asOf ? formatShortDate(a.asOf) : "—"}</td>
                <td style={{ textAlign: "right" }}>
                  <button className="btn ghost small" onClick={() => setEditing({ asset: a, kind: a.kind })}>
                    Atualizar valor
                  </button>
                  <button
                    className="icon-btn small"
                    title="Arquivar"
                    onClick={async () => (await confirm({ title: "Arquivar?", body: `${a.name} deixa de contar no patrimônio.`, confirmLabel: "Arquivar" })) && archiveAsset(a.id).catch(fail)}
                  >
                    <Archive />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </Exportable>
      )}
      {editing && <AssetDialog {...editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function AssetDialog({ asset, kind, onClose }: { asset?: Asset; kind: "asset" | "debt"; onClose: () => void }) {
  const { fail } = useFeedback();
  const [name, setName] = useState(asset?.name ?? "");
  const [value, setValue] = useState<number | null>(asset?.value ?? null);
  const [date, setDate] = useState(today());
  const save = () => (asset ? setAssetValue(asset.id, value ?? 0, date) : createAsset(name, kind, value ?? 0, date)).then(onClose, fail);
  return (
    <Modal
      title={asset ? `Valor de ${asset.name}` : kind === "debt" ? "Nova dívida" : "Novo bem"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      {!asset && (
        <div className="field">
          <label>Nome</label>
          <input className="input" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "debt" ? "Ex.: Financiamento do carro" : "Ex.: Carro, imóvel, investimento fora das contas"} />
        </div>
      )}
      <div className="field">
        <label>{kind === "debt" ? "Saldo devedor" : "Valor estimado"}</label>
        <MoneyInput value={value} onChange={setValue} />
      </div>
      <div className="field">
        <label>Data do valor</label>
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
    </Modal>
  );
}

/* ───────────── c) Dízimo e esmola ───────────── */

const pctLabel = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;

function GivingSection() {
  const { fail } = useFeedback();
  const refs = useFinRefs();
  const { data: cfg } = useQuery(getGivingConfig, [], ["settings"]);
  const to = today().slice(0, 7);
  const from = addMonths(to, -5);
  const { data: months = [] } = useQuery(() => (cfg ? givingSeries(from, to, cfg) : Promise.resolve([])), [cfg, from, to], ["finance"]);
  const [goal, setGoal] = useState<string | null>(null);
  if (!cfg) return null;
  const expense = refs.categories.filter((c) => c.kind === "expense");
  const set = (patch: Partial<typeof cfg>) => setGivingConfig({ ...cfg, ...patch }).catch(fail);
  const configured = cfg.titheCategoryId || cfg.almsCategoryId;

  return (
    <section className="wealth-section">
      <h2 className="section-sub">Dízimo e esmola</h2>
      <div className="toolbar" style={{ flexWrap: "wrap", gap: 12, marginBottom: 12 }}>
        <label className="small">
          Categoria do dízimo{" "}
          <select className="select" value={cfg.titheCategoryId ?? ""} onChange={(e) => set({ titheCategoryId: e.target.value || null })}>
            <option value="">—</option>
            {expense.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          Categoria da esmola{" "}
          <select className="select" value={cfg.almsCategoryId ?? ""} onChange={(e) => set({ almsCategoryId: e.target.value || null })}>
            <option value="">—</option>
            {expense.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          Meta (% da receita, opcional){" "}
          <input
            className="input"
            style={{ width: 70 }}
            inputMode="decimal"
            value={goal ?? (cfg.goalPct != null ? String(cfg.goalPct).replace(".", ",") : "")}
            onChange={(e) => setGoal(e.target.value)}
            onBlur={() => {
              if (goal == null) return;
              const v = goal.trim() ? Number(goal.replace(",", ".")) : null;
              setGoal(null);
              void set({ goalPct: v });
            }}
          />
        </label>
      </div>
      {!configured ? (
        <p className="muted small">Escolha as categorias de despesa que você usa para dízimo e esmola; o percentual é calculado sobre a receita realizada de cada mês.</p>
      ) : (
        <Exportable name="Dízimo e esmola">
        <table className="ledger">
          <thead>
            <tr>
              <th>Mês</th>
              <th className="num">Receita</th>
              <th className="num">Dízimo</th>
              <th className="num">Esmola</th>
              <th className="num">% da receita</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <td>{monthLabel(m.month)}</td>
                <td className="num">{formatMoney(m.income)}</td>
                <td className="num">{formatMoney(m.tithe)}</td>
                <td className="num">{formatMoney(m.alms)}</td>
                <td className="num">
                  {m.pct == null ? <span className="muted">sem receita</span> : pctLabel(m.pct)}
                  {m.pct != null && cfg.goalPct != null && <span className={m.pct >= cfg.goalPct ? "ok-text" : "muted"}> {m.pct >= cfg.goalPct ? "✓" : `meta ${pctLabel(cfg.goalPct)}`}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </Exportable>
      )}
    </section>
  );
}

/* ───────────── d) Assinaturas ───────────── */

const FREQ_LABEL = { weekly: "semanal", monthly: "mensal", yearly: "anual" } as const;

function SubscriptionsSection() {
  const { data: recs = [] } = useQuery(listRecurrences, [], ["finance"]);
  const to = today().slice(0, 7);
  const { data: history = [] } = useQuery(
    () => listTransactions({ fromMonth: addMonths(to, -11), toMonth: to, kinds: ["expense"], status: "cleared", order: "date_asc" }),
    [to],
    ["finance"],
  );
  const active = recs.filter((r) => r.kind === "expense" && r.active && (!r.endDate || r.endDate >= today()));
  const detected = detectSubscriptions(
    history.filter((t) => !t.recurrenceId && !t.installmentGroup),
    active.map((r) => r.description),
  );
  const total = active.reduce((a, r) => a + annualCost(r.amount, r.frequency), 0);

  return (
    <section className="wealth-section">
      <h2 className="section-sub">Assinaturas</h2>
      {active.length === 0 && detected.length === 0 && (
        <p className="muted small">Nenhuma assinatura: nem recorrências de despesa, nem cobranças repetidas no histórico dos últimos 12 meses.</p>
      )}
      {active.length > 0 && (
        <>
          <p className="serif-text">
            <span className="num goal-amount">{formatMoney(total)}</span> <span className="muted small">por ano nas recorrências de despesa</span>
          </p>
          <Exportable name="Assinaturas (recorrências)">
          <table className="ledger">
            <thead>
              <tr>
                <th>Recorrência</th>
                <th>Frequência</th>
                <th className="num">Valor</th>
                <th className="num">Por ano</th>
              </tr>
            </thead>
            <tbody>
              {active.map((r) => (
                <tr key={r.id}>
                  <td>{r.description}</td>
                  <td className="muted">{FREQ_LABEL[r.frequency]}</td>
                  <td className="num">{formatMoney(r.amount)}</td>
                  <td className="num">{formatMoney(annualCost(r.amount, r.frequency))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </Exportable>
        </>
      )}
      {detected.length > 0 && (
        <>
          <h3 className="mini-head" style={{ marginTop: 16 }}>
            Parecem assinaturas (cobranças parecidas em meses seguidos)
          </h3>
          <Exportable name="Possíveis assinaturas">
          <table className="ledger">
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Meses</th>
                <th className="num">Última</th>
                <th className="num">Por ano, se continuar</th>
              </tr>
            </thead>
            <tbody>
              {detected.map((d) => (
                <tr key={d.description}>
                  <td>{d.description}</td>
                  <td className="muted">
                    {monthLabel(d.months[0], "short")} a {monthLabel(d.months[d.months.length - 1], "short")}
                  </td>
                  <td className="num">{formatMoney(d.amount)}</td>
                  <td className="num">{formatMoney(d.annual)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </Exportable>
          <p className="faint small">Sugestão a partir do histórico; confira e, se for mesmo uma assinatura, cadastre a recorrência.</p>
        </>
      )}
    </section>
  );
}
