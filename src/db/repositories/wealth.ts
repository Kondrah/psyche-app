/**
 * Tesouro, além do fluxo do mês: caixinhas (metas de poupança), patrimônio líquido, dízimo e
 * esmola, e assinaturas. Tudo calculado dos registros; nada estimado sem dizer.
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { today } from "../../lib/dates";
import { newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { accountBalances, balanceSeries, monthlyTotals } from "./finance";
import { getSetting, setSetting } from "./settings";
import { addMonths } from "../../lib/finance";

const db = () => getDb();
const changed = () => emitChange("finance");

/* ───────────── a) Caixinhas ───────────── */

export interface Goal {
  id: string;
  name: string;
  /** Centavos. */
  target: number;
  accountId: string | null;
  dueDate: string | null;
  /** Guardado até agora: saldo da conta ligada, ou soma dos aportes. */
  saved: number;
}

export async function listGoals(): Promise<Goal[]> {
  const rows = await db().select<{ id: string; name: string; target: number; account_id: string | null; due_date: string | null; moved: number | null }>(
    `SELECT g.*, (SELECT SUM(amount) FROM fin_goal_moves m WHERE m.goal_id = g.id) AS moved FROM fin_goals g
     WHERE g.archived_at IS NULL ORDER BY g.created_at`,
  );
  const balances = rows.some((r) => r.account_id) ? await accountBalances() : new Map();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    target: Number(r.target),
    accountId: r.account_id,
    dueDate: r.due_date,
    saved: r.account_id ? (balances.get(r.account_id)?.current ?? 0) : Number(r.moved ?? 0),
  }));
}

export async function saveGoal(input: { id?: string; name: string; target: number; accountId?: string | null; dueDate?: string | null }): Promise<string> {
  if (!Number.isInteger(input.target) || input.target <= 0) throw new ValidationError("A meta precisa de um valor maior que zero.");
  const name = requireText(input.name, "Nome da caixinha", 80);
  const params = [name, input.target, input.accountId || null, input.dueDate || null];
  if (input.id) {
    await db().execute("UPDATE fin_goals SET name = ?, target = ?, account_id = ?, due_date = ? WHERE id = ?", [...params, input.id]);
    changed();
    return input.id;
  }
  const id = newId();
  await db().execute("INSERT INTO fin_goals (id, name, target, account_id, due_date, created_at) VALUES (?, ?, ?, ?, ?, ?)", [id, ...params, nowIso()]);
  changed();
  return id;
}

export async function archiveGoal(id: string): Promise<void> {
  await db().execute("UPDATE fin_goals SET archived_at = ? WHERE id = ?", [nowIso(), id]);
  changed();
}

/** Aporte (positivo) ou retirada (negativo) numa caixinha sem conta ligada. */
export async function moveGoal(goalId: string, amount: number, note = "", date = today()): Promise<void> {
  if (!Number.isInteger(amount) || amount === 0) throw new ValidationError("Informe um valor.");
  const [g] = await db().select<{ account_id: string | null }>("SELECT account_id FROM fin_goals WHERE id = ?", [goalId]);
  if (!g) throw new ValidationError("Caixinha não encontrada.");
  if (g.account_id) throw new ValidationError("Esta caixinha acompanha o saldo de uma conta: registre a transferência no Tesouro.");
  await db().execute("INSERT INTO fin_goal_moves (id, goal_id, date, amount, note, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
    newId(),
    goalId,
    date,
    amount,
    optionalText(note, 200).trim(),
    nowIso(),
  ]);
  changed();
}

/* ───────────── b) Patrimônio líquido ───────────── */

export interface Asset {
  id: string;
  name: string;
  kind: "asset" | "debt";
  /** Último valor informado (centavos) e a data dele. */
  value: number;
  asOf: string | null;
}

export async function listAssets(): Promise<Asset[]> {
  const rows = await db().select<{ id: string; name: string; kind: "asset" | "debt"; value: number | null; as_of: string | null }>(
    `SELECT a.id, a.name, a.kind,
       (SELECT value FROM fin_asset_values v WHERE v.asset_id = a.id ORDER BY date DESC LIMIT 1) AS value,
       (SELECT MAX(date) FROM fin_asset_values v WHERE v.asset_id = a.id) AS as_of
     FROM fin_assets a WHERE a.archived_at IS NULL ORDER BY a.kind, a.created_at`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, value: Number(r.value ?? 0), asOf: r.as_of }));
}

export async function createAsset(name: string, kind: "asset" | "debt", value: number, date = today()): Promise<string> {
  const id = newId();
  await db().execute("INSERT INTO fin_assets (id, name, kind, created_at) VALUES (?, ?, ?, ?)", [id, requireText(name, "Nome", 80), kind, nowIso()]);
  await setAssetValue(id, value, date);
  return id;
}

export async function setAssetValue(id: string, value: number, date = today()): Promise<void> {
  if (!Number.isInteger(value) || value < 0) throw new ValidationError("Valor inválido.");
  await db().execute("INSERT INTO fin_asset_values (asset_id, date, value) VALUES (?, ?, ?) ON CONFLICT (asset_id, date) DO UPDATE SET value = excluded.value", [id, date, value]);
  changed();
}

export async function archiveAsset(id: string): Promise<void> {
  await db().execute("UPDATE fin_assets SET archived_at = ? WHERE id = ?", [nowIso(), id]);
  changed();
}

export interface NetWorthPoint {
  month: string;
  accounts: number;
  cardDebt: number;
  assets: number;
  debts: number;
  net: number;
}

const monthEnd = (m: string) => `${addMonths(m, 1)}-00`; // comparação de texto: tudo < "AAAA-MM+1-00"

/**
 * Patrimônio líquido no fim de cada mês: saldo das contas − faturas de cartão em aberto + bens −
 * dívidas informados (o último valor informado até o fim do mês). As caixinhas sem conta não
 * entram: são destinações do dinheiro que já está nas contas.
 */
export async function netWorthSeries(fromMonth: string, toMonth: string): Promise<NetWorthPoint[]> {
  const accounts = new Map((await balanceSeries(fromMonth, toMonth)).map((p) => [p.month, p.balance]));
  const values = await db().select<{ asset_id: string; kind: string; date: string; value: number }>(
    "SELECT v.asset_id, a.kind, v.date, v.value FROM fin_asset_values v JOIN fin_assets a ON a.id = v.asset_id WHERE a.archived_at IS NULL ORDER BY v.date",
  );
  const out: NetWorthPoint[] = [];
  for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) {
    const end = monthEnd(m);
    const [c] = await db().select<{ d: number | null }>(
      `SELECT SUM(CASE kind WHEN 'expense' THEN amount WHEN 'refund' THEN -amount WHEN 'card_payment' THEN -amount ELSE 0 END) AS d
       FROM fin_transactions WHERE card_id IS NOT NULL AND status = 'cleared' AND date < ?`,
      [end],
    );
    const latest = new Map<string, { kind: string; value: number }>();
    for (const v of values) if (v.date < end) latest.set(v.asset_id, { kind: v.kind, value: Number(v.value) });
    const assets = [...latest.values()].filter((v) => v.kind === "asset").reduce((a, v) => a + v.value, 0);
    const debts = [...latest.values()].filter((v) => v.kind === "debt").reduce((a, v) => a + v.value, 0);
    const acc = accounts.get(m) ?? 0;
    const cardDebt = Math.max(0, Number(c?.d ?? 0));
    out.push({ month: m, accounts: acc, cardDebt, assets, debts, net: acc - cardDebt + assets - debts });
  }
  return out;
}

/* ───────────── c) Dízimo e esmola ───────────── */

export interface GivingConfig {
  titheCategoryId: string | null;
  almsCategoryId: string | null;
  /** Meta opcional, em % da receita do mês (ex.: 10). */
  goalPct: number | null;
}

const GIVING_KEY = "finance.giving";
export const getGivingConfig = () => getSetting<GivingConfig>(GIVING_KEY, { titheCategoryId: null, almsCategoryId: null, goalPct: null });
export async function setGivingConfig(c: GivingConfig): Promise<void> {
  if (c.goalPct != null && (!Number.isFinite(c.goalPct) || c.goalPct <= 0 || c.goalPct > 100)) throw new ValidationError("Meta: de 0 a 100%.");
  await setSetting(GIVING_KEY, c);
}

export interface GivingMonth {
  month: string;
  income: number;
  tithe: number;
  alms: number;
  /** (dízimo + esmola) / receita, em %; null sem receita no mês. */
  pct: number | null;
}

/** Dízimo e esmola por mês (mês de competência, como os relatórios), contra a receita realizada. */
export async function givingSeries(fromMonth: string, toMonth: string, c: GivingConfig): Promise<GivingMonth[]> {
  const totals = await monthlyTotals(fromMonth, toMonth);
  const byCat = await db().select<{ m: string; category_id: string; total: number }>(
    `SELECT ref_month AS m, category_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS total FROM fin_transactions
     WHERE status = 'cleared' AND kind IN ('expense','refund') AND ref_month BETWEEN ? AND ? AND category_id IN (?, ?) GROUP BY m, category_id`,
    [fromMonth, toMonth, c.titheCategoryId ?? "", c.almsCategoryId ?? ""],
  );
  const out: GivingMonth[] = [];
  for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) {
    const income = totals.get(m)?.income ?? 0;
    const sum = (id: string | null) => (id ? Math.max(0, byCat.filter((r) => r.m === m && r.category_id === id).reduce((a, r) => a + Number(r.total), 0)) : 0);
    const tithe = sum(c.titheCategoryId);
    const alms = c.almsCategoryId === c.titheCategoryId ? 0 : sum(c.almsCategoryId);
    out.push({ month: m, income, tithe, alms, pct: income > 0 ? ((tithe + alms) / income) * 100 : null });
  }
  return out;
}
