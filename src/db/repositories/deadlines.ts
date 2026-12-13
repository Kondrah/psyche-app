import { getDb, SqlValue } from "../client";
import { isValidLocalDateTime, parseLocalDateTime, toLocalDateTime } from "../../lib/dates";
import { emitChange } from "../../lib/events";
import { clampPriority, newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { Deadline, Priority } from "../../types/models";

interface Row {
  id: string;
  title: string;
  description: string;
  due_at: string;
  priority: number;
  remind_minutes_before: number | null;
  notified_at: string | null;
  done_at: string | null;
  created_at: string;
  updated_at: string;
}

const toDeadline = (r: Row): Deadline => ({
  id: r.id,
  title: r.title,
  description: r.description,
  dueAt: r.due_at,
  priority: clampPriority(r.priority),
  remindMinutesBefore: r.remind_minutes_before == null ? null : Number(r.remind_minutes_before),
  notifiedAt: r.notified_at,
  doneAt: r.done_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function checkDue(dueAt: string): string {
  if (!isValidLocalDateTime(dueAt)) throw new ValidationError("Data e hora do prazo inválidas.");
  return dueAt;
}

function checkRemind(v: number | null | undefined): number | null {
  if (v == null) return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 60 * 24 * 60) throw new ValidationError("Antecedência do lembrete inválida.");
  return n;
}

export interface NewDeadline {
  title: string;
  dueAt: string;
  description?: string;
  priority?: Priority;
  remindMinutesBefore?: number | null;
}

export async function createDeadline(input: NewDeadline): Promise<Deadline> {
  const id = newId();
  const now = nowIso();
  await getDb().execute(
    `INSERT INTO deadlines (id, title, description, due_at, priority, remind_minutes_before, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      requireText(input.title, "Título do prazo", 300),
      optionalText(input.description, 20_000),
      checkDue(input.dueAt),
      clampPriority(input.priority),
      checkRemind(input.remindMinutesBefore),
      now,
      now,
    ],
  );
  emitChange("deadlines");
  return (await getDeadline(id))!;
}

export async function getDeadline(id: string): Promise<Deadline | null> {
  const rows = await getDb().select<Row>("SELECT * FROM deadlines WHERE id = ?", [id]);
  return rows[0] ? toDeadline(rows[0]) : null;
}

export async function listDeadlines(opts: { includeDone?: boolean; order?: "date" | "priority" } = {}): Promise<Deadline[]> {
  const order = opts.order === "priority" ? "priority DESC, due_at ASC" : "due_at ASC, priority DESC";
  const rows = await getDb().select<Row>(
    `SELECT * FROM deadlines ${opts.includeDone ? "" : "WHERE done_at IS NULL"} ORDER BY (done_at IS NOT NULL), ${order}`,
  );
  return rows.map(toDeadline);
}

export async function upcomingDeadlines(limit = 5): Promise<Deadline[]> {
  const rows = await getDb().select<Row>(`SELECT * FROM deadlines WHERE done_at IS NULL ORDER BY due_at ASC LIMIT ?`, [limit]);
  return rows.map(toDeadline);
}

export async function deadlinesBetween(from: string, to: string): Promise<Deadline[]> {
  const rows = await getDb().select<Row>(`SELECT * FROM deadlines WHERE due_at >= ? AND due_at < ? ORDER BY due_at`, [from, to]);
  return rows.map(toDeadline);
}

/** Prazos vencidos e ainda não concluídos, do mais antigo ao mais recente. */
export async function overdueDeadlines(now = new Date()): Promise<Deadline[]> {
  const rows = await getDb().select<Row>("SELECT * FROM deadlines WHERE done_at IS NULL AND due_at < ? ORDER BY due_at", [toLocalDateTime(now)]);
  return rows.map(toDeadline);
}

export async function updateDeadline(
  id: string,
  patch: Partial<Pick<Deadline, "title" | "description" | "dueAt" | "priority" | "remindMinutesBefore">>,
): Promise<void> {
  const sets: string[] = [];
  const params: SqlValue[] = [];
  if (patch.title !== undefined) {
    sets.push("title = ?");
    params.push(requireText(patch.title, "Título do prazo", 300));
  }
  if (patch.description !== undefined) {
    sets.push("description = ?");
    params.push(optionalText(patch.description, 20_000));
  }
  if (patch.dueAt !== undefined) {
    sets.push("due_at = ?", "notified_at = NULL");
    params.push(checkDue(patch.dueAt));
  }
  if (patch.priority !== undefined) {
    sets.push("priority = ?");
    params.push(clampPriority(patch.priority));
  }
  if (patch.remindMinutesBefore !== undefined) {
    sets.push("remind_minutes_before = ?", "notified_at = NULL");
    params.push(checkRemind(patch.remindMinutesBefore));
  }
  if (!sets.length) return;
  sets.push("updated_at = ?");
  params.push(nowIso(), id);
  await getDb().execute(`UPDATE deadlines SET ${sets.join(", ")} WHERE id = ?`, params);
  emitChange("deadlines");
}

export async function setDeadlineDone(id: string, done: boolean): Promise<void> {
  await getDb().execute("UPDATE deadlines SET done_at = ?, updated_at = ? WHERE id = ?", [done ? nowIso() : null, nowIso(), id]);
  emitChange("deadlines");
}

export async function deleteDeadline(id: string): Promise<void> {
  await getDb().execute("DELETE FROM deadlines WHERE id = ?", [id]);
  emitChange("deadlines");
}

/** Prazos cujo lembrete já deveria ter disparado e ainda não foi notificado. */
export async function dueReminders(now = new Date()): Promise<Deadline[]> {
  const rows = await getDb().select<Row>(
    "SELECT * FROM deadlines WHERE done_at IS NULL AND notified_at IS NULL AND remind_minutes_before IS NOT NULL",
  );
  return rows.map(toDeadline).filter((d) => {
    const at = parseLocalDateTime(d.dueAt).getTime() - (d.remindMinutesBefore ?? 0) * 60_000;
    return at <= now.getTime();
  });
}

export async function markNotified(id: string): Promise<void> {
  await getDb().execute("UPDATE deadlines SET notified_at = ? WHERE id = ?", [nowIso(), id]);
}

export const isOverdue = (d: Deadline, now = new Date()): boolean => !d.doneAt && d.dueAt < toLocalDateTime(now);
