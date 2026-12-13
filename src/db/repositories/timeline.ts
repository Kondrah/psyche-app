/**
 * Linha da vida: uma só linha do tempo, por data, cruzando as áreas. Cada evento vem de um
 * registro real (nada é resumido por estimativa): páginas escritas, leituras terminadas, dias de
 * estudo, gastos acima de um limite escolhido, solenidades e festas do calendário calculado e
 * intenções atendidas.
 */
import { getDb } from "../client";
import { addDays, diffDays, toLocalDate } from "../../lib/dates";
import { upcomingCelebrations } from "../../lib/liturgy";
import { formatMoney } from "../../lib/money";
import { formatMinutes } from "../../lib/timer";
import { EntityRef } from "../../types/models";
import { getSetting, setSetting } from "./settings";

export type TimelineArea = "notes" | "reading" | "study" | "money" | "liturgy" | "prayer";

export const TIMELINE_AREA_LABEL: Record<TimelineArea, string> = {
  notes: "Escrita",
  reading: "Leituras",
  study: "Estudo",
  money: "Gastos grandes",
  liturgy: "Celebrações",
  prayer: "Intenções",
};

export interface TimelineEvent {
  date: string;
  area: TimelineArea;
  title: string;
  detail?: string;
  ref?: EntityRef;
  route?: string;
}

export const getBigExpense = () => getSetting<number>("timeline.bigExpense", 30000);
export const setBigExpense = (cents: number) => setSetting("timeline.bigExpense", Math.max(100, Math.round(cents)));

const localDay = (iso: string) => toLocalDate(new Date(iso));

/** Solenidades do intervalo, calculadas uma vez por intervalo (o cálculo litúrgico é puro). */
const solemnityCache = new Map<string, { date: string; name: string }[]>();
function solemnities(from: string, to: string, region: "brasil" | "geral") {
  const key = `${from}:${to}:${region}`;
  let v = solemnityCache.get(key);
  if (!v) {
    v = upcomingCelebrations(from, diffDays(from, to), region)
      .filter((c) => c.c.rank === "solemnity")
      .map((c) => ({ date: c.date, name: c.c.name }));
    if (solemnityCache.size > 50) solemnityCache.clear();
    solemnityCache.set(key, v);
  }
  return v;
}

export async function timelineBetween(from: string, to: string, opts: { bigExpense: number; region?: "brasil" | "geral" }): Promise<TimelineEvent[]> {
  const db = getDb();
  const fromIso = new Date(`${from}T00:00:00`).toISOString();
  const toIso = new Date(`${addDays(to, 1)}T00:00:00`).toISOString();
  const out: TimelineEvent[] = [];

  const notes = await db.select<{ id: string; title: string; created_at: string }>(
    "SELECT id, title, created_at FROM items WHERE kind = 'note' AND archived_at IS NULL AND created_at >= ? AND created_at < ? ORDER BY created_at",
    [fromIso, toIso],
  );
  for (const n of notes) out.push({ date: localDay(n.created_at), area: "notes", title: n.title || "Página sem título", ref: { type: "item", id: n.id } });

  const books = await db.select<{ item_id: string; title: string; finished_on: string }>(
    "SELECT b.item_id, i.title, b.finished_on FROM reading_books b JOIN items i ON i.id = b.item_id WHERE b.finished_on BETWEEN ? AND ?",
    [from, to],
  );
  for (const b of books) out.push({ date: b.finished_on, area: "reading", title: `Leitura terminada: ${b.title || "sem título"}`, ref: { type: "item", id: b.item_id } });

  const study = await db.select<{ date: string; secs: number; subjects: string | null }>(
    `SELECT s.date, SUM(s.duration_seconds) AS secs, group_concat(DISTINCT sub.name) AS subjects FROM study_sessions s
     LEFT JOIN study_subjects sub ON sub.id = s.subject_id WHERE s.status = 'done' AND s.date BETWEEN ? AND ? GROUP BY s.date`,
    [from, to],
  );
  for (const s of study)
    out.push({ date: s.date, area: "study", title: `Estudo: ${formatMinutes(Math.round(Number(s.secs ?? 0) / 60))}`, detail: s.subjects?.split(",").join(", ") ?? "", route: "/estudos/progresso" });

  const big = await db.select<{ id: string; date: string; description: string; amount: number }>(
    "SELECT id, date, description, amount FROM fin_transactions WHERE kind = 'expense' AND status = 'cleared' AND amount >= ? AND date BETWEEN ? AND ? ORDER BY date",
    [opts.bigExpense, from, to],
  );
  for (const t of big) out.push({ date: t.date, area: "money", title: `${formatMoney(t.amount)} · ${t.description || "gasto"}`, ref: { type: "transaction", id: t.id } });

  for (const c of solemnities(from, to, opts.region ?? "brasil")) out.push({ date: c.date, area: "liturgy", title: c.name, route: "/oracoes/calendario" });

  const answered = await db.select<{ title: string; closed_at: string }>(
    "SELECT title, closed_at FROM prayer_intentions WHERE status = 'answered' AND closed_at >= ? AND closed_at < ?",
    [fromIso, toIso],
  );
  for (const a of answered) out.push({ date: localDay(a.closed_at), area: "prayer", title: `Intenção atendida: ${a.title}`, route: "/oracoes/intencoes" });

  const order: TimelineArea[] = ["liturgy", "prayer", "reading", "notes", "study", "money"];
  return out.sort((a, b) => a.date.localeCompare(b.date) || order.indexOf(a.area) - order.indexOf(b.area));
}
