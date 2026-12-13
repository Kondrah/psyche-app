import { getDb } from "../client";
import { Period, PeriodKey, seasonPeriods } from "../../lib/seasons";
import { emitChange } from "../../lib/events";
import { addDays } from "../../lib/dates";
import { bool, newId, nowIso, requireText, ValidationError } from "../../lib/util";
import { getSetting, setSetting } from "./settings";
import { Region } from "../../lib/liturgy";
import { getRosaryLog } from "./prayer";

export interface PeriodReport extends Period {
  days: number;
  studyMinutes: number;
  spent: number;
  prayerDays: number;
  pagesWritten: number;
}

const dayCount = (a: string, b: string) => Math.round((new Date(`${b}T12:00`).getTime() - new Date(`${a}T12:00`).getTime()) / 86_400_000) + 1;

/**
 * Relatório de um ano litúrgico: por período, tempo de estudo, gastos (como vividos, pela data),
 * dias com algum registro de oração (rotina, terço ou diário) e páginas escritas.
 */
export async function seasonReport(year: number, region: Region = "brasil"): Promise<PeriodReport[]> {
  const periods = seasonPeriods(year, region);
  const from = periods[0].from;
  const to = periods[periods.length - 1].to;
  const db = getDb();
  const study = await db.select<{ date: string; secs: number }>(
    "SELECT date, SUM(duration_seconds) AS secs FROM study_sessions WHERE status = 'done' AND date BETWEEN ? AND ? GROUP BY date",
    [from, to],
  );
  const money = await db.select<{ date: string; spent: number }>(
    `SELECT date, SUM(CASE WHEN kind = 'expense' THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END) AS spent
     FROM fin_transactions WHERE status = 'cleared' AND date BETWEEN ? AND ? GROUP BY date`,
    [from, to],
  );
  const prayer = new Set<string>();
  for (const r of await db.select<{ date: string }>("SELECT DISTINCT date FROM prayer_routine_log WHERE date BETWEEN ? AND ?", [from, to])) prayer.add(r.date);
  for (const r of await getRosaryLog()) if (r.date >= from && r.date <= to) prayer.add(r.date);
  // Datas de criação gravadas em UTC: a conversão para o dia local é feita aqui.
  const created = await db.select<{ kind: string; subtype: string | null; created_at: string }>(
    "SELECT kind, subtype, created_at FROM items WHERE created_at >= ? AND created_at < ?",
    [new Date(`${from}T00:00:00`).toISOString(), new Date(`${to}T23:59:59.999`).toISOString()],
  );
  const local = (iso: string) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  for (const c of created) if (c.kind === "prayer" && c.subtype === "journal") prayer.add(local(c.created_at));

  return periods.map((p) => {
    const inP = (d: string) => d >= p.from && d <= p.to;
    return {
      ...p,
      days: dayCount(p.from, p.to),
      studyMinutes: Math.round(study.filter((s) => inP(s.date)).reduce((a, s) => a + Number(s.secs), 0) / 60),
      spent: Math.max(0, money.filter((m) => inP(m.date)).reduce((a, m) => a + Number(m.spent), 0)),
      prayerDays: [...prayer].filter(inP).length,
      pagesWritten: created.filter((c) => (c.kind === "note" || c.kind === "knowledge") && inP(local(c.created_at))).length,
    };
  });
}

/* ───────────── Propósitos de tempo litúrgico ───────────── */

export type PurposeKind = "study" | "prayer" | "alms" | "free";

export interface Purpose {
  id: string;
  year: number;
  period: PeriodKey;
  kind: PurposeKind;
  text: string;
  /** Minutos (estudo), dias (oração) ou centavos (esmola); null nos livres. */
  target: number | null;
  categoryId: string | null;
  done: boolean;
  /** Quanto já foi feito no tempo (registros com data dentro dele), na mesma unidade da meta. */
  progress: number;
}

function periodOf(year: number, key: PeriodKey, region: Region = "brasil"): Period {
  const p = seasonPeriods(year, region).find((x) => x.key === key);
  if (!p) throw new ValidationError("Tempo litúrgico inválido.");
  return p;
}

export async function listPurposes(year: number, key: PeriodKey): Promise<Purpose[]> {
  const db = getDb();
  const p = periodOf(year, key);
  const rows = await db.select<{ id: string; kind: PurposeKind; text: string; target: number | null; category_id: string | null; done: number }>(
    "SELECT * FROM purposes WHERE year = ? AND period = ? ORDER BY position, created_at",
    [year, key],
  );
  const report = (await seasonReport(year)).find((r) => r.key === key)!;
  const out: Purpose[] = [];
  for (const r of rows) {
    let progress = 0;
    if (r.kind === "study") progress = report.studyMinutes;
    else if (r.kind === "prayer") progress = report.prayerDays;
    else if (r.kind === "alms" && r.category_id) {
      const [m] = await db.select<{ v: number | null }>(
        `SELECT SUM(CASE WHEN kind = 'expense' THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END) AS v
         FROM fin_transactions WHERE status = 'cleared' AND category_id = ? AND date BETWEEN ? AND ?`,
        [r.category_id, p.from, p.to],
      );
      progress = Math.max(0, Number(m?.v ?? 0));
    }
    out.push({ id: r.id, year, period: key, kind: r.kind, text: r.text, target: r.target == null ? null : Number(r.target), categoryId: r.category_id, done: bool(r.done), progress });
  }
  return out;
}

export async function createPurpose(input: { year: number; period: PeriodKey; kind: PurposeKind; text: string; target?: number | null; categoryId?: string | null }): Promise<string> {
  periodOf(input.year, input.period);
  const text = requireText(input.text, "Propósito", 200);
  if (input.kind !== "free" && !(Number(input.target) > 0)) throw new ValidationError("Dê uma meta maior que zero.");
  if (input.kind === "alms" && !input.categoryId) throw new ValidationError("Escolha a categoria do Tesouro que conta como esmola ou doação.");
  const id = newId();
  await getDb().execute(
    `INSERT INTO purposes (id, year, period, kind, text, target, category_id, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM purposes WHERE year = ? AND period = ?), ?)`,
    [id, input.year, input.period, input.kind, text, input.kind === "free" ? null : Math.round(Number(input.target)), input.kind === "alms" ? input.categoryId! : null, input.year, input.period, nowIso()],
  );
  emitChange("prayer");
  return id;
}

export async function setPurposeDone(id: string, done: boolean): Promise<void> {
  await getDb().execute("UPDATE purposes SET done = ? WHERE id = ?", [done ? 1 : 0, id]);
  emitChange("prayer");
}

export async function deletePurpose(id: string): Promise<void> {
  await getDb().execute("DELETE FROM purposes WHERE id = ?", [id]);
  emitChange("prayer");
}

const reviewKey = (year: number, key: PeriodKey) => `purposes.review.${year}.${key}`;
export const getPurposeReview = (year: number, key: PeriodKey) => getSetting<string>(reviewKey(year, key), "");
export const setPurposeReview = (year: number, key: PeriodKey, text: string) => setSetting(reviewKey(year, key), text);

/* ───────────── Mapa de constância ───────────── */

export interface ConstancyDay {
  date: string;
  prayer: boolean;
  study: boolean;
  writing: boolean;
}

/**
 * Um registro por dia do intervalo: houve oração (rotina, terço ou diário), estudo (sessão
 * realizada) e escrita (palavras novas ou página criada)? Mesmas regras do relatório por tempos.
 */
export async function constancy(from: string, to: string): Promise<ConstancyDay[]> {
  const db = getDb();
  const prayer = new Set<string>();
  for (const r of await db.select<{ date: string }>("SELECT DISTINCT date FROM prayer_routine_log WHERE date BETWEEN ? AND ?", [from, to])) prayer.add(r.date);
  for (const r of await getRosaryLog()) if (r.date >= from && r.date <= to) prayer.add(r.date);
  const study = new Set((await db.select<{ date: string }>("SELECT DISTINCT date FROM study_sessions WHERE status = 'done' AND date BETWEEN ? AND ?", [from, to])).map((r) => r.date));
  const writing = new Set((await db.select<{ date: string }>("SELECT date FROM writing_log WHERE words > 0 AND date BETWEEN ? AND ?", [from, to])).map((r) => r.date));
  const created = await db.select<{ kind: string; subtype: string | null; created_at: string }>(
    "SELECT kind, subtype, created_at FROM items WHERE created_at >= ? AND created_at < ? AND kind IN ('note','prayer')",
    [new Date(`${from}T00:00:00`).toISOString(), new Date(`${to}T23:59:59.999`).toISOString()],
  );
  for (const c of created) {
    const d = new Date(c.created_at);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (c.kind === "note") writing.add(day);
    else if (c.subtype === "journal") prayer.add(day);
  }
  const out: ConstancyDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, prayer: prayer.has(d), study: study.has(d), writing: writing.has(d) });
  return out;
}
