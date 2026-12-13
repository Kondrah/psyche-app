/**
 * Regra de vida (Horário consagrado): o planejado são os blocos; o que aconteceu vem dos registros
 * de cada área (sessões do cronômetro, rotina de oração marcada, tarefas concluídas). O descanso
 * não é medido por nenhuma área, e a tela diz isso.
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { addDays } from "../../lib/dates";
import { RuleBlock, RuleKind, validTime } from "../../lib/rule";
import { newId, nowIso, optionalText, ValidationError } from "../../lib/util";

const db = () => getDb();
const KINDS: RuleKind[] = ["prayer", "study", "work", "rest", "other"];

export async function listBlocks(): Promise<RuleBlock[]> {
  return db().select<RuleBlock>("SELECT id, kind, label, start, end, days FROM rule_blocks ORDER BY start, created_at");
}

function check(b: Omit<RuleBlock, "id">) {
  if (!KINDS.includes(b.kind)) throw new ValidationError("Tipo de bloco inválido.");
  if (!validTime(b.start) || !validTime(b.end)) throw new ValidationError("Horário inválido (use HH:MM).");
  if (b.start === b.end) throw new ValidationError("O bloco precisa ter duração.");
  if (!/^[01]{7}$/.test(b.days) || b.days === "0000000") throw new ValidationError("Escolha pelo menos um dia.");
}

export async function saveBlock(b: Omit<RuleBlock, "id"> & { id?: string }): Promise<string> {
  check(b);
  const label = optionalText(b.label, 80).trim();
  if (b.id) {
    await db().execute("UPDATE rule_blocks SET kind = ?, label = ?, start = ?, end = ?, days = ? WHERE id = ?", [b.kind, label, b.start, b.end, b.days, b.id]);
    emitChange("settings");
    return b.id;
  }
  const id = newId();
  await db().execute("INSERT INTO rule_blocks (id, kind, label, start, end, days, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [id, b.kind, label, b.start, b.end, b.days, nowIso()]);
  emitChange("settings");
  return id;
}

export async function deleteBlock(id: string): Promise<void> {
  await db().execute("DELETE FROM rule_blocks WHERE id = ?", [id]);
  emitChange("settings");
}

export interface Lived {
  study: { startedAt: string; endedAt: string; minutes: number; subject: string }[];
  prayers: { name: string; time: string | null }[];
  tasks: { title: string; doneAt: string }[];
}

/** O que os registros dizem de um dia. */
export async function livedOn(date: string): Promise<Lived> {
  const from = new Date(`${date}T00:00:00`).toISOString();
  const to = new Date(`${addDays(date, 1)}T00:00:00`).toISOString();
  const study = await db().select<{ started_at: string; ended_at: string; duration_seconds: number; name: string | null }>(
    `SELECT s.started_at, s.ended_at, s.duration_seconds, sub.name FROM study_sessions s LEFT JOIN study_subjects sub ON sub.id = s.subject_id
     WHERE s.status = 'done' AND s.date = ? AND s.started_at IS NOT NULL ORDER BY s.started_at`,
    [date],
  );
  const prayers = await db().select<{ name: string; time: string | null }>(
    "SELECT r.name, r.time FROM prayer_routine_log l JOIN prayer_routines r ON r.id = l.routine_id WHERE l.date = ? ORDER BY r.time, r.name",
    [date],
  );
  const tasks = await db().select<{ title: string; done_at: string }>("SELECT title, done_at FROM tasks WHERE done_at >= ? AND done_at < ? ORDER BY done_at", [from, to]);
  return {
    study: study.map((s) => ({ startedAt: s.started_at, endedAt: s.ended_at, minutes: Math.round(Number(s.duration_seconds ?? 0) / 60), subject: s.name ?? "" })),
    prayers,
    tasks: tasks.map((t) => ({ title: t.title, doneAt: t.done_at })),
  };
}
