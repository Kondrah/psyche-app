/**
 * Tempo de foco em tarefas: o mesmo cronômetro global de Estudos, iniciado numa tarefa. Cada
 * sessão encerrada vira uma linha; a tarefa e o projeto somam o tempo.
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { newId, nowIso, optionalText, ValidationError } from "../../lib/util";

export interface TimeEntry {
  id: string;
  taskId: string | null;
  projectId: string | null;
  title: string;
  startedAt: string;
  endedAt: string;
  seconds: number;
  notes: string;
}

export async function recordTimeEntry(input: { taskId: string; startedAt: string; endedAt: string; seconds: number; notes?: string }): Promise<string> {
  if (!Number.isFinite(input.seconds) || input.seconds < 0 || input.seconds > 24 * 3600) throw new ValidationError("Duração inválida.");
  const [task] = await getDb().select<{ title: string; project_id: string | null }>("SELECT title, project_id FROM tasks WHERE id = ?", [input.taskId]);
  if (!task) throw new ValidationError("A tarefa não existe mais.");
  const id = newId();
  await getDb().execute(
    `INSERT INTO time_entries (id, task_id, project_id, title, started_at, ended_at, seconds, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.taskId, task.project_id, task.title, input.startedAt, input.endedAt, Math.round(input.seconds), optionalText(input.notes, 5000), nowIso()],
  );
  emitChange("tasks");
  emitChange("projects");
  return id;
}

const toEntry = (r: { id: string; task_id: string | null; project_id: string | null; title: string; started_at: string; ended_at: string; seconds: number; notes: string }): TimeEntry => ({
  id: r.id,
  taskId: r.task_id,
  projectId: r.project_id,
  title: r.title,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  seconds: Number(r.seconds),
  notes: r.notes,
});

export async function entriesOfTask(taskId: string): Promise<TimeEntry[]> {
  return (await getDb().select<Parameters<typeof toEntry>[0]>("SELECT * FROM time_entries WHERE task_id = ? ORDER BY started_at DESC", [taskId])).map(toEntry);
}

export async function entriesOfProject(projectId: string): Promise<TimeEntry[]> {
  return (await getDb().select<Parameters<typeof toEntry>[0]>("SELECT * FROM time_entries WHERE project_id = ? ORDER BY started_at DESC", [projectId])).map(toEntry);
}

export async function deleteTimeEntry(id: string): Promise<void> {
  await getDb().execute("DELETE FROM time_entries WHERE id = ?", [id]);
  emitChange("tasks");
  emitChange("projects");
}

/** Segundos registrados por projeto (para as listas). */
export async function secondsByProject(): Promise<Map<string, number>> {
  const rows = await getDb().select<{ project_id: string; s: number }>("SELECT project_id, SUM(seconds) AS s FROM time_entries WHERE project_id IS NOT NULL GROUP BY project_id");
  return new Map(rows.map((r) => [r.project_id, Number(r.s)]));
}

/** "1 h 05 min", "25 min", "menos de 1 min". */
export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return "menos de 1 min";
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}
