/**
 * Novenas: nove dias de oração a partir de uma data. O texto vem do acervo (oração embutida com
 * fonte ou oração pessoal) ou é colado pelo usuário; o app só acompanha os dias, lembra e põe o
 * dia na folha do dia.
 */
import { getDb } from "../client";
import { prayerByKey } from "../../content/prayers";
import { addDays, diffDays, toLocalDate, today } from "../../lib/dates";
import { emitChange } from "../../lib/events";
import { newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { getItem } from "./items";
import { getSetting, setSetting } from "./settings";

const db = () => getDb();
const changed = () => emitChange("prayer");

export interface Novena {
  id: string;
  title: string;
  prayerRef: string | null;
  text: string;
  intention: string;
  startDate: string;
  reminderTime: string | null;
  doneDays: number[];
}

/** Dia da novena (1–9) numa data, ou null fora dela. */
export function novenaDay(start: string, date: string): number | null {
  const d = diffDays(start, date) + 1;
  return d >= 1 && d <= 9 ? d : null;
}

export const novenaEnd = (start: string) => addDays(start, 8);

export async function listNovenas(): Promise<Novena[]> {
  const rows = await db().select<{ id: string; title: string; prayer_ref: string | null; text: string; intention: string; start_date: string; reminder_time: string | null }>(
    "SELECT * FROM novenas ORDER BY start_date DESC, created_at DESC",
  );
  const log = await db().select<{ novena_id: string; day: number }>("SELECT novena_id, day FROM novena_log");
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    prayerRef: r.prayer_ref,
    text: r.text,
    intention: r.intention,
    startDate: r.start_date,
    reminderTime: r.reminder_time,
    doneDays: log.filter((l) => l.novena_id === r.id).map((l) => Number(l.day)).sort((a, b) => a - b),
  }));
}

export interface NovenaInput {
  title: string;
  prayerRef?: string | null;
  text?: string;
  intention?: string;
  startDate: string;
  reminderTime?: string | null;
}

export async function createNovena(input: NovenaInput): Promise<string> {
  const ref = input.prayerRef || null;
  const text = optionalText(input.text, 20_000).trim();
  if (!ref && !text) throw new ValidationError("Escolha uma oração do acervo ou cole o texto da novena.");
  if (ref && !(await prayerText(ref))) throw new ValidationError("Oração do acervo não encontrada.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new ValidationError("Data de início inválida.");
  if (input.reminderTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.reminderTime)) throw new ValidationError("Horário do lembrete inválido.");
  const id = newId();
  await db().execute(
    "INSERT INTO novenas (id, title, prayer_ref, text, intention, start_date, reminder_time, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [id, requireText(input.title, "Nome da novena", 200), ref, text, optionalText(input.intention, 2000).trim(), input.startDate, input.reminderTime || null, nowIso()],
  );
  changed();
  return id;
}

export async function deleteNovena(id: string): Promise<void> {
  await db().execute("DELETE FROM novenas WHERE id = ?", [id]);
  changed();
}

export async function setNovenaDay(id: string, day: number, done: boolean, date = today()): Promise<void> {
  if (!Number.isInteger(day) || day < 1 || day > 9) throw new ValidationError("Dia da novena inválido.");
  if (done) await db().execute("INSERT OR IGNORE INTO novena_log (novena_id, day, date) VALUES (?, ?, ?)", [id, day, date]);
  else await db().execute("DELETE FROM novena_log WHERE novena_id = ? AND day = ?", [id, day]);
  changed();
}

/** Texto da oração e a sua fonte: do acervo embutido ("builtin:chave"), pessoal ("item:id") ou colado. */
export async function prayerText(ref: string | null, pasted = ""): Promise<{ text: string; source: string } | null> {
  if (!ref) return pasted ? { text: pasted, source: "Texto colado por você" } : null;
  if (ref.startsWith("builtin:")) {
    const p = prayerByKey(ref.slice(8));
    return p ? { text: p.text, source: p.source } : null;
  }
  if (ref.startsWith("item:")) {
    const it = await getItem(ref.slice(5));
    return it && it.kind === "prayer" ? { text: it.content, source: "Oração pessoal" } : null;
  }
  return null;
}

/** Novenas com dia previsto hoje (para a folha do dia). */
export async function novenasOn(date: string): Promise<(Novena & { day: number })[]> {
  return (await listNovenas()).flatMap((n) => {
    const day = novenaDay(n.startDate, date);
    return day ? [{ ...n, day }] : [];
  });
}

/** Lembretes devidos agora: no horário (até 3 h depois), dia ainda não rezado, ainda não avisado hoje. */
export async function dueNovenaReminders(now = new Date()): Promise<(Novena & { day: number })[]> {
  const date = toLocalDate(now);
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const lim = new Date(now.getTime() - 3 * 3600_000);
  const limHm = toLocalDate(lim) === date ? `${String(lim.getHours()).padStart(2, "0")}:${String(lim.getMinutes()).padStart(2, "0")}` : "00:00";
  const sent = await getSetting<{ date: string; ids: string[] }>("novena.notified", { date, ids: [] });
  const ids = sent.date === date ? sent.ids : [];
  return (await novenasOn(date)).filter((n) => n.reminderTime && n.reminderTime <= hm && n.reminderTime >= limHm && !n.doneDays.includes(n.day) && !ids.includes(n.id));
}

export async function markNovenaNotified(ids: string[], now = new Date()): Promise<void> {
  const date = toLocalDate(now);
  const sent = await getSetting<{ date: string; ids: string[] }>("novena.notified", { date, ids: [] });
  await setSetting("novena.notified", { date, ids: [...(sent.date === date ? sent.ids : []), ...ids] });
}
