/**
 * Leituras: acompanhamento de livros e artigos do Conhecimento (página atual, fila ordenável,
 * sessões cronometradas). O estado de leitura do registro (`kn_meta.reading`) acompanha:
 * começar → "Lendo"; terminar → "Lido".
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { newId, nowIso, ValidationError } from "../../lib/util";
import { toLocalDate, today } from "../../lib/dates";
import { getMeta, setMeta } from "./knowledge";
import { getSetting, setSetting } from "./settings";

const db = () => getDb();
const changed = () => {
  emitChange("knowledge");
  emitChange("items");
};

export interface ReadingBook {
  itemId: string;
  title: string;
  author: string;
  totalPages: number | null;
  currentPage: number;
  queuePosition: number | null;
  startedOn: string | null;
  finishedOn: string | null;
}

export interface ReadingSession {
  id: string;
  itemId: string;
  date: string;
  startedAt: string;
  endedAt: string;
  seconds: number;
  fromPage: number;
  toPage: number;
}

interface BookRow {
  item_id: string;
  title: string;
  fields: string | null;
  total_pages: number | null;
  current_page: number;
  queue_position: number | null;
  started_on: string | null;
  finished_on: string | null;
}

const author = (fields: string | null) => {
  try {
    return String(JSON.parse(fields ?? "{}").author ?? "");
  } catch {
    return "";
  }
};

const toBook = (r: BookRow): ReadingBook => ({
  itemId: r.item_id,
  title: r.title,
  author: author(r.fields),
  totalPages: r.total_pages == null ? null : Number(r.total_pages),
  currentPage: Number(r.current_page),
  queuePosition: r.queue_position == null ? null : Number(r.queue_position),
  startedOn: r.started_on,
  finishedOn: r.finished_on,
});

export async function listReadingBooks(): Promise<ReadingBook[]> {
  const rows = await db().select<BookRow>(
    `SELECT b.*, i.title, m.fields FROM reading_books b JOIN items i ON i.id = b.item_id LEFT JOIN kn_meta m ON m.item_id = b.item_id
     WHERE i.archived_at IS NULL ORDER BY b.queue_position IS NULL, b.queue_position, b.started_on DESC, b.finished_on DESC`,
  );
  return rows.map(toBook);
}

/** Registros de livro/artigo ainda não acompanhados (para pôr na fila). */
export async function untrackedBooks(): Promise<{ id: string; title: string }[]> {
  return db().select<{ id: string; title: string }>(
    `SELECT i.id, i.title FROM items i WHERE i.kind = 'knowledge' AND i.subtype IN ('book','article') AND i.archived_at IS NULL
       AND i.id NOT IN (SELECT item_id FROM reading_books) ORDER BY i.title COLLATE NOCASE`,
  );
}

const pagesFromFields = async (itemId: string) => {
  const n = parseInt((await getMeta(itemId)).fields.pages ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Põe um livro no fim da fila. O total de páginas vem do campo "Páginas" do registro, se houver. */
export async function enqueue(itemId: string): Promise<void> {
  await db().execute(
    `INSERT INTO reading_books (item_id, total_pages, queue_position, updated_at)
     VALUES (?, ?, (SELECT COALESCE(MAX(queue_position), 0) + 1 FROM reading_books), ?)
     ON CONFLICT (item_id) DO UPDATE SET queue_position = excluded.queue_position, updated_at = excluded.updated_at`,
    [itemId, await pagesFromFields(itemId), nowIso()],
  );
  changed();
}

/** Troca de lugar com o vizinho na fila. */
export async function moveInQueue(itemId: string, dir: -1 | 1): Promise<void> {
  const queue = (await listReadingBooks()).filter((b) => b.queuePosition != null);
  const i = queue.findIndex((b) => b.itemId === itemId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= queue.length) return;
  await db().transaction([
    { sql: "UPDATE reading_books SET queue_position = ? WHERE item_id = ?", params: [queue[j].queuePosition, queue[i].itemId] },
    { sql: "UPDATE reading_books SET queue_position = ? WHERE item_id = ?", params: [queue[i].queuePosition, queue[j].itemId] },
  ]);
  changed();
}

export async function startReading(itemId: string, on = today()): Promise<void> {
  const total = await pagesFromFields(itemId);
  await db().execute(
    `INSERT INTO reading_books (item_id, total_pages, started_on, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (item_id) DO UPDATE SET queue_position = NULL, started_on = COALESCE(reading_books.started_on, excluded.started_on),
       finished_on = NULL, total_pages = COALESCE(reading_books.total_pages, excluded.total_pages), updated_at = excluded.updated_at`,
    [itemId, total, on, nowIso()],
  );
  await setMeta(itemId, { reading: "reading" });
  changed();
}

export async function setTotalPages(itemId: string, total: number | null): Promise<void> {
  if (total != null && (!Number.isInteger(total) || total < 1 || total > 100_000)) throw new ValidationError("Total de páginas inválido.");
  await db().execute("UPDATE reading_books SET total_pages = ?, updated_at = ? WHERE item_id = ?", [total, nowIso(), itemId]);
  changed();
}

export async function finishReading(itemId: string, on = today()): Promise<void> {
  await db().execute(
    "UPDATE reading_books SET finished_on = ?, queue_position = NULL, current_page = COALESCE(total_pages, current_page), updated_at = ? WHERE item_id = ?",
    [on, nowIso(), itemId],
  );
  await setMeta(itemId, { reading: "read" });
  changed();
}

export async function stopTracking(itemId: string): Promise<void> {
  await db().execute("DELETE FROM reading_books WHERE item_id = ?", [itemId]);
  changed();
}

/** Registra uma sessão e avança a página atual. Chegar ao total encerra o livro. */
export async function recordReading(input: { itemId: string; startedAt: string; endedAt: string; toPage: number }): Promise<string> {
  const [b] = await db().select<{ current_page: number; total_pages: number | null }>("SELECT current_page, total_pages FROM reading_books WHERE item_id = ?", [input.itemId]);
  if (!b) throw new ValidationError("Este livro não está sendo acompanhado.");
  const from = Number(b.current_page);
  const total = b.total_pages == null ? null : Number(b.total_pages);
  const to = Math.trunc(input.toPage);
  if (!Number.isFinite(to) || to < from) throw new ValidationError(`A página final não pode ser menor que a atual (${from}).`);
  if (total && to > total) throw new ValidationError(`O livro tem ${total} páginas.`);
  const seconds = Math.round((Date.parse(input.endedAt) - Date.parse(input.startedAt)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 16 * 3600) throw new ValidationError("Duração da sessão inválida.");
  const id = newId();
  const date = toLocalDate(new Date(input.startedAt));
  await db().transaction([
    {
      sql: `INSERT INTO reading_sessions (id, item_id, date, started_at, ended_at, seconds, from_page, to_page, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [id, input.itemId, date, input.startedAt, input.endedAt, seconds, from, to, nowIso()],
    },
    { sql: "UPDATE reading_books SET current_page = ?, started_on = COALESCE(started_on, ?), queue_position = NULL, updated_at = ? WHERE item_id = ?", params: [to, date, nowIso(), input.itemId] },
  ]);
  if (total && to >= total) await finishReading(input.itemId, date);
  else if ((await getMeta(input.itemId)).reading !== "reading") await setMeta(input.itemId, { reading: "reading" });
  changed();
  return id;
}

export async function readingSessions(itemId?: string): Promise<ReadingSession[]> {
  const rows = await db().select<{ id: string; item_id: string; date: string; started_at: string; ended_at: string; seconds: number; from_page: number; to_page: number }>(
    `SELECT * FROM reading_sessions ${itemId ? "WHERE item_id = ?" : ""} ORDER BY started_at`,
    itemId ? [itemId] : [],
  );
  return rows.map((r) => ({
    id: r.id,
    itemId: r.item_id,
    date: r.date,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    seconds: Number(r.seconds),
    fromPage: Number(r.from_page),
    toPage: Number(r.to_page),
  }));
}

/* ───────────── Sessão em andamento (sobrevive a recarregar e fechar o app) ───────────── */

export interface ActiveReading {
  itemId: string;
  startedAt: string;
}
const ACTIVE_KEY = "reading.active";
export const getActiveReading = () => getSetting<ActiveReading | null>(ACTIVE_KEY, null);
export const setActiveReading = (a: ActiveReading | null) => setSetting(ACTIVE_KEY, a);
