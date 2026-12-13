/**
 * Repositório de Orações. Intenções, rotina e notas litúrgicas são registros privados, locais.
 * Orações pessoais e o diário espiritual reutilizam `items` (editor, busca, tags, relações),
 * com a classificação do microcosmo em `prayer_meta`.
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { addDays, isValidLocalDate, toLocalDate, today } from "../../lib/dates";
import { bool, newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { Item } from "../../types/models";
import { createItem, listItems } from "./items";
import { getSetting, setSetting } from "./settings";

const db = () => getDb();
const changed = () => emitChange("prayer");

/* ───────────── Orações pessoais e diário ───────────── */

export type PrayerItemType = "prayer" | "journal";

export const JOURNAL_TYPES = [
  ["reflexao", "Reflexão"],
  ["agradecimento", "Agradecimento"],
  ["intencao", "Intenção"],
  ["passagem", "Passagem bíblica"],
  ["experiencia", "Experiência de oração"],
  ["observacao", "Observação pessoal"],
  ["exame", "Exame do dia"],
] as const;

export const JOURNAL_LABEL = Object.fromEntries(JOURNAL_TYPES) as Record<string, string>;

export interface PrayerItem extends Item {
  metaCategory: string | null;
  reference: string;
}

/** Itens de Orações por tipo. Registros antigos sem subtipo são tratados como orações pessoais. */
export async function listPrayerItems(type: PrayerItemType, archived = false): Promise<PrayerItem[]> {
  const all = await listItems({ kind: "prayer", archived, order: "created" });
  const wanted = all.filter((i) => (type === "journal" ? i.subtype === "journal" : i.subtype !== "journal"));
  if (!wanted.length) return [];
  const rows = await db().select<{ item_id: string; category: string; reference: string }>(
    `SELECT item_id, category, reference FROM prayer_meta WHERE item_id IN (${wanted.map(() => "?").join(",")})`,
    wanted.map((i) => i.id),
  );
  const meta = new Map(rows.map((r) => [r.item_id, r]));
  return wanted.map((i) => ({ ...i, metaCategory: meta.get(i.id)?.category ?? null, reference: meta.get(i.id)?.reference ?? "" }));
}

export async function createPrayerItem(type: PrayerItemType, input: { title?: string; content?: string; category: string; reference?: string }): Promise<Item> {
  const item = await createItem({ kind: "prayer", subtype: type, title: input.title ?? "", content: input.content ?? "" });
  await setPrayerMeta(item.id, input.category, input.reference ?? "");
  return item;
}

export async function setPrayerMeta(itemId: string, category: string, reference = ""): Promise<void> {
  await db().execute(
    "INSERT INTO prayer_meta (item_id, category, reference) VALUES (?, ?, ?) ON CONFLICT (item_id) DO UPDATE SET category = excluded.category, reference = excluded.reference",
    [itemId, requireText(category, "Categoria", 60), optionalText(reference, 500)],
  );
  changed();
}

export async function getPrayerMeta(itemId: string): Promise<{ category: string; reference: string } | null> {
  const rows = await db().select<{ category: string; reference: string }>("SELECT category, reference FROM prayer_meta WHERE item_id = ?", [itemId]);
  return rows[0] ?? null;
}

/* ───────────── Favoritos e preferências ───────────── */

export const getFavorites = () => getSetting<string[]>("prayer.favorites", []);

export async function toggleFavorite(ref: string): Promise<boolean> {
  const list = await getFavorites();
  const on = !list.includes(ref);
  await setSetting("prayer.favorites", on ? [...list, ref] : list.filter((x) => x !== ref));
  changed();
  return on;
}

export type PrayerRegion = "brasil" | "geral";
export const getRegion = () => getSetting<PrayerRegion>("prayer.region", "brasil");
export async function setRegion(r: PrayerRegion): Promise<void> {
  await setSetting("prayer.region", r);
  changed();
}

/* ───────────── Intenções ───────────── */

export type IntentionStatus = "open" | "answered" | "archived";

export interface Intention {
  id: string;
  title: string;
  description: string;
  category: string;
  status: IntentionStatus;
  notes: string;
  createdAt: string;
  closedAt: string | null;
  prayedCount: number;
  lastPrayed: string | null;
}

interface IntentionRow {
  id: string;
  title: string;
  description: string;
  category: string;
  status: IntentionStatus;
  notes: string;
  created_at: string;
  closed_at: string | null;
  n: number;
  last: string | null;
}

export async function listIntentions(status?: IntentionStatus): Promise<Intention[]> {
  const rows = await db().select<IntentionRow>(
    `SELECT i.*, (SELECT COUNT(*) FROM prayer_intention_log l WHERE l.intention_id = i.id) AS n,
            (SELECT MAX(date) FROM prayer_intention_log l WHERE l.intention_id = i.id) AS last
     FROM prayer_intentions i ${status ? "WHERE i.status = ?" : ""} ORDER BY i.status = 'open' DESC, i.created_at DESC`,
    status ? [status] : [],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    status: r.status,
    notes: r.notes,
    createdAt: r.created_at,
    closedAt: r.closed_at,
    prayedCount: Number(r.n),
    lastPrayed: r.last,
  }));
}

export interface IntentionInput {
  title: string;
  description?: string;
  category?: string;
  notes?: string;
}

export async function createIntention(input: IntentionInput): Promise<string> {
  const id = newId();
  const now = nowIso();
  await db().execute(
    "INSERT INTO prayer_intentions (id, title, description, category, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, requireText(input.title, "Intenção", 200), optionalText(input.description, 5000), optionalText(input.category, 60).trim(), optionalText(input.notes, 10_000), now, now],
  );
  changed();
  return id;
}

export async function updateIntention(id: string, input: IntentionInput): Promise<void> {
  await db().execute("UPDATE prayer_intentions SET title = ?, description = ?, category = ?, notes = ?, updated_at = ? WHERE id = ?", [
    requireText(input.title, "Intenção", 200),
    optionalText(input.description, 5000),
    optionalText(input.category, 60).trim(),
    optionalText(input.notes, 10_000),
    nowIso(),
    id,
  ]);
  changed();
}

export async function setIntentionStatus(id: string, status: IntentionStatus): Promise<void> {
  await db().execute("UPDATE prayer_intentions SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?", [
    status,
    status === "open" ? null : nowIso(),
    nowIso(),
    id,
  ]);
  changed();
}

export async function deleteIntention(id: string): Promise<void> {
  await db().execute("DELETE FROM prayer_intentions WHERE id = ?", [id]);
  changed();
}

/** Registra que se rezou por esta intenção (uma vez por dia, com nota opcional). */
export async function logIntentionPrayer(id: string, date = today(), note = ""): Promise<boolean> {
  const exists = await db().select("SELECT 1 FROM prayer_intention_log WHERE intention_id = ? AND date = ?", [id, date]);
  if (exists.length && !note) return false;
  await db().execute("INSERT INTO prayer_intention_log (id, intention_id, date, note, created_at) VALUES (?, ?, ?, ?, ?)", [
    newId(),
    id,
    date,
    optionalText(note, 2000),
    nowIso(),
  ]);
  changed();
  return true;
}

export async function intentionLog(id: string): Promise<{ date: string; note: string }[]> {
  return db().select("SELECT date, note FROM prayer_intention_log WHERE intention_id = ? ORDER BY date DESC, created_at DESC LIMIT 60", [id]);
}

/* ───────────── Rotina de oração ───────────── */

export interface Routine {
  id: string;
  name: string;
  prayerRef: string | null;
  time: string | null;
  /** 7 caracteres, domingo a sábado: "1" = dia previsto. */
  days: string;
  reminder: boolean;
  active: boolean;
}

interface RoutineRow {
  id: string;
  name: string;
  prayer_ref: string | null;
  time: string | null;
  days: string;
  reminder: number;
  active: number;
}

const toRoutine = (r: RoutineRow): Routine => ({
  id: r.id,
  name: r.name,
  prayerRef: r.prayer_ref,
  time: r.time,
  days: /^[01]{7}$/.test(r.days) ? r.days : "1111111",
  reminder: bool(r.reminder),
  active: bool(r.active),
});

export async function listRoutines(includeInactive = false): Promise<Routine[]> {
  const rows = await db().select<RoutineRow>(
    `SELECT * FROM prayer_routines ${includeInactive ? "" : "WHERE active = 1"} ORDER BY active DESC, COALESCE(time, '99:99'), position`,
  );
  return rows.map(toRoutine);
}

export type RoutineInput = Omit<Routine, "id" | "active">;

function checkRoutine(r: RoutineInput) {
  if (r.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) throw new ValidationError("Horário inválido.");
  if (!/^[01]{7}$/.test(r.days) || r.days === "0000000") throw new ValidationError("Escolha ao menos um dia da semana.");
  if (r.reminder && !r.time) throw new ValidationError("Para lembrar, defina um horário.");
}

export async function createRoutine(r: RoutineInput): Promise<string> {
  checkRoutine(r);
  const id = newId();
  await db().execute(
    `INSERT INTO prayer_routines (id, name, prayer_ref, time, days, reminder, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM prayer_routines), ?)`,
    [id, requireText(r.name, "Nome", 120), r.prayerRef, r.time || null, r.days, r.reminder ? 1 : 0, nowIso()],
  );
  changed();
  return id;
}

export async function updateRoutine(id: string, r: RoutineInput): Promise<void> {
  checkRoutine(r);
  await db().execute("UPDATE prayer_routines SET name = ?, prayer_ref = ?, time = ?, days = ?, reminder = ? WHERE id = ?", [
    requireText(r.name, "Nome", 120),
    r.prayerRef,
    r.time || null,
    r.days,
    r.reminder ? 1 : 0,
    id,
  ]);
  changed();
}

export async function setRoutineActive(id: string, active: boolean): Promise<void> {
  await db().execute("UPDATE prayer_routines SET active = ? WHERE id = ?", [active ? 1 : 0, id]);
  changed();
}

export async function deleteRoutine(id: string): Promise<void> {
  await db().execute("DELETE FROM prayer_routines WHERE id = ?", [id]);
  changed();
}

export async function setRoutineDone(id: string, date: string, done: boolean): Promise<void> {
  if (!isValidLocalDate(date)) throw new ValidationError("Data inválida.");
  if (done) await db().execute("INSERT OR IGNORE INTO prayer_routine_log (routine_id, date) VALUES (?, ?)", [id, date]);
  else await db().execute("DELETE FROM prayer_routine_log WHERE routine_id = ? AND date = ?", [id, date]);
  changed();
}

export async function routineLog(from: string, to: string): Promise<Set<string>> {
  const rows = await db().select<{ routine_id: string; date: string }>("SELECT routine_id, date FROM prayer_routine_log WHERE date BETWEEN ? AND ?", [from, to]);
  return new Set(rows.map((r) => `${r.routine_id}:${r.date}`));
}

export const scheduledOn = (r: Pick<Routine, "days">, date: string) => r.days[new Date(`${date}T12:00:00`).getDay()] === "1";

/**
 * Lembretes de rotina devidos agora: ativos, com lembrete, previstos para hoje, já no horário,
 * ainda não feitos e ainda não avisados hoje. Avisa só até 3 horas depois do horário.
 */
export async function dueRoutineReminders(now = new Date()): Promise<Routine[]> {
  const date = toLocalDate(now);
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const notified = await getSetting<{ date: string; ids: string[] }>("prayer.notified", { date, ids: [] });
  const sent = notified.date === date ? notified.ids : [];
  const done = await routineLog(date, date);
  const limit = new Date(now.getTime() - 3 * 3600_000);
  const limitHm = toLocalDate(limit) === date ? `${String(limit.getHours()).padStart(2, "0")}:${String(limit.getMinutes()).padStart(2, "0")}` : "00:00";
  return (await listRoutines()).filter(
    (r) => r.reminder && r.time && scheduledOn(r, date) && r.time <= hm && r.time >= limitHm && !done.has(`${r.id}:${date}`) && !sent.includes(r.id),
  );
}

export async function markRoutineNotified(ids: string[], now = new Date()): Promise<void> {
  const date = toLocalDate(now);
  const notified = await getSetting<{ date: string; ids: string[] }>("prayer.notified", { date, ids: [] });
  await setSetting("prayer.notified", { date, ids: [...(notified.date === date ? notified.ids : []), ...ids] });
}

/* ───────────── Notas litúrgicas do dia ───────────── */

export async function getLiturgyNote(date: string): Promise<{ readings: string; notes: string } | null> {
  const rows = await db().select<{ readings: string; notes: string }>("SELECT readings, notes FROM prayer_liturgy_notes WHERE date = ?", [date]);
  return rows[0] ?? null;
}

export async function setLiturgyNote(date: string, readings: string, notes: string): Promise<void> {
  if (!isValidLocalDate(date)) throw new ValidationError("Data inválida.");
  if (!readings.trim() && !notes.trim()) await db().execute("DELETE FROM prayer_liturgy_notes WHERE date = ?", [date]);
  else
    await db().execute(
      "INSERT INTO prayer_liturgy_notes (date, readings, notes, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (date) DO UPDATE SET readings = excluded.readings, notes = excluded.notes, updated_at = excluded.updated_at",
      [date, optionalText(readings, 50_000), optionalText(notes, 50_000), nowIso()],
    );
  changed();
}

export async function liturgyNoteDates(from: string, to: string): Promise<Set<string>> {
  const rows = await db().select<{ date: string }>("SELECT date FROM prayer_liturgy_notes WHERE date BETWEEN ? AND ?", [from, to]);
  return new Set(rows.map((r) => r.date));
}

/* ───────────── Rosário ───────────── */

export interface RosaryState {
  set: "gozosos" | "luminosos" | "dolorosos" | "gloriosos";
  step: number;
  updatedAt: string;
}

export const getRosaryState = () => getSetting<RosaryState | null>("prayer.rosary", null);

export async function setRosaryState(s: RosaryState | null): Promise<void> {
  await setSetting("prayer.rosary", s);
}

/** Meditação pessoal por mistério (texto do usuário, opcional). */
export const getMeditations = () => getSetting<Record<string, string>>("prayer.meditations", {});

export async function setMeditation(key: string, text: string): Promise<void> {
  const all = await getMeditations();
  if (text.trim()) all[key] = optionalText(text, 10_000);
  else delete all[key];
  await setSetting("prayer.meditations", all);
  changed();
}

/** Rosários concluídos (para o histórico pessoal). */
export async function logRosary(set: string, date = today()): Promise<void> {
  const list = await getSetting<{ date: string; set: string }[]>("prayer.rosaryLog", []);
  await setSetting("prayer.rosaryLog", [{ date, set }, ...list].slice(0, 400));
  changed();
}

export const getRosaryLog = () => getSetting<{ date: string; set: string }[]>("prayer.rosaryLog", []);

/** Dias com alguma prática registrada nos últimos `days` dias (rotina, rosário ou diário). */
export async function practiceDays(days = 30, ref = today()): Promise<Map<string, number>> {
  const from = addDays(ref, -(days - 1));
  const out = new Map<string, number>();
  const add = (d: string) => out.set(d, (out.get(d) ?? 0) + 1);
  for (const k of await routineLog(from, ref)) add(k.split(":")[1]);
  for (const r of await getRosaryLog()) if (r.date >= from && r.date <= ref) add(r.date);
  const rows = await db().select<{ created_at: string }>("SELECT created_at FROM items WHERE kind = 'prayer' AND subtype = 'journal' AND created_at >= ?", [
    `${addDays(from, -1)}T00:00:00`,
  ]);
  for (const r of rows) {
    const d = toLocalDate(new Date(r.created_at));
    if (d >= from && d <= ref) add(d);
  }
  return out;
}

