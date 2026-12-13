import { getDb, SqlValue } from "../client";
import { isValidLocalDate, parseLocalDateTime, today } from "../../lib/dates";
import { nextOccurrence, Recurrence, RECURRENCES } from "../../lib/recurrence";
import { emitChange } from "../../lib/events";
import { clampPriority, newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { Priority, Task } from "../../types/models";

interface Row {
  id: string;
  title: string;
  notes: string;
  priority: number;
  due_date: string | null;
  due_time: string | null;
  remind_minutes_before: number | null;
  recurrence: string | null;
  next_task_id: string | null;
  steps_total?: number | null;
  steps_done?: number | null;
  project_id: string | null;
  project_title: string | null;
  done_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

const toTask = (r: Row): Task => ({
  id: r.id,
  title: r.title,
  notes: r.notes,
  priority: clampPriority(r.priority),
  dueDate: r.due_date,
  dueTime: r.due_date ? r.due_time : null,
  remindMinutesBefore: r.due_date && r.remind_minutes_before != null ? Number(r.remind_minutes_before) : null,
  recurrence: r.due_date && RECURRENCES.includes(r.recurrence as Recurrence) ? (r.recurrence as Recurrence) : null,
  stepsTotal: Number(r.steps_total ?? 0),
  stepsDone: Number(r.steps_done ?? 0),
  projectId: r.project_id,
  projectTitle: r.project_title,
  doneAt: r.done_at,
  position: Number(r.position),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function checkDate(date: string | null | undefined): string | null {
  if (date == null || date === "") return null;
  if (!isValidLocalDate(date)) throw new ValidationError("Data inválida.");
  return date;
}

/** Horário HH:MM (00:00–23:59) ou null. */
function checkTime(time: string | null | undefined): string | null {
  if (time == null || time === "") return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ValidationError("Horário inválido.");
  return time;
}

/** Antecedência do lembrete em minutos (0 = na hora; até 30 dias) ou null. */
function checkRemind(v: number | null | undefined): number | null {
  if (v == null) return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 60 * 24 * 30) throw new ValidationError("Antecedência do lembrete inválida.");
  return n;
}

/** Horário usado para o lembrete de uma tarefa sem horário. */
export const DEFAULT_REMINDER_TIME = "09:00";

export async function createTask(input: {
  title: string;
  dueDate?: string | null;
  dueTime?: string | null;
  priority?: Priority;
  notes?: string;
  projectId?: string | null;
  recurrence?: Recurrence | null;
}): Promise<Task> {
  const id = newId();
  const now = nowIso();
  const due = checkDate(input.dueDate);
  const time = due ? checkTime(input.dueTime) : null;
  const pos = await getDb().select<{ p: number | null }>(
    "SELECT MAX(position) AS p FROM tasks WHERE due_date IS ?",
    [due],
  );
  await getDb().execute(
    `INSERT INTO tasks (id, title, notes, priority, due_date, due_time, recurrence, project_id, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      requireText(input.title, "Título da tarefa", 300),
      optionalText(input.notes, 10_000),
      clampPriority(input.priority),
      due,
      time,
      due && input.recurrence && RECURRENCES.includes(input.recurrence) ? input.recurrence : null,
      input.projectId ?? null,
      Number(pos[0]?.p ?? 0) + 1,
      now,
      now,
    ],
  );
  emitChange("tasks");
  return (await getTask(id))!;
}

export async function getTask(id: string): Promise<Task | null> {
  const rows = await getDb().select<Row>(`${SELECT} WHERE t.id = ?`, [id]);
  return rows[0] ? toTask(rows[0]) : null;
}

const SELECT = `SELECT t.*, (SELECT title FROM projects p WHERE p.id = t.project_id) AS project_title,
  (SELECT COUNT(*) FROM task_steps s WHERE s.task_id = t.id) AS steps_total,
  (SELECT COUNT(*) FROM task_steps s WHERE s.task_id = t.id AND s.done_at IS NOT NULL) AS steps_done
  FROM tasks t`;

// Pendentes primeiro; dentro delas, as com horário em ordem cronológica, depois as demais.
const ORDER = "ORDER BY (done_at IS NOT NULL), (due_time IS NULL), due_time, priority DESC, position, created_at";

export async function tasksBetween(from: string, to: string): Promise<Task[]> {
  const rows = await getDb().select<Row>(`${SELECT} WHERE due_date BETWEEN ? AND ? ${ORDER}`, [from, to]);
  return rows.map(toTask);
}

export const tasksOn = (date: string): Promise<Task[]> => tasksBetween(date, date);

/** Tarefas não concluídas com data anterior a `date`. */
export async function overdueTasks(date: string): Promise<Task[]> {
  const rows = await getDb().select<Row>(`${SELECT} WHERE due_date < ? AND done_at IS NULL ${ORDER}`, [date]);
  return rows.map(toTask);
}

export async function undatedTasks(includeDone = false): Promise<Task[]> {
  const rows = await getDb().select<Row>(
    `${SELECT} WHERE due_date IS NULL ${includeDone ? "" : "AND done_at IS NULL"} ${ORDER}`,
  );
  return rows.map(toTask);
}

/** Tarefas de um projeto: as sem data por último entre as pendentes, na ordem em que serão feitas. */
export async function tasksOfProject(projectId: string): Promise<Task[]> {
  const rows = await getDb().select<Row>(`${SELECT} WHERE project_id = ? ORDER BY (done_at IS NOT NULL), (due_date IS NULL), due_date, priority DESC, position`, [projectId]);
  return rows.map(toTask);
}

export async function updateTask(id: string, patch: Partial<Pick<Task, "title" | "notes" | "priority" | "dueDate" | "dueTime" | "recurrence" | "projectId" | "remindMinutesBefore">>): Promise<void> {
  const sets: string[] = [];
  const params: SqlValue[] = [];
  if (patch.title !== undefined) {
    sets.push("title = ?");
    params.push(requireText(patch.title, "Título da tarefa", 300));
  }
  if (patch.notes !== undefined) {
    sets.push("notes = ?");
    params.push(optionalText(patch.notes, 10_000));
  }
  if (patch.priority !== undefined) {
    sets.push("priority = ?");
    params.push(clampPriority(patch.priority));
  }
  const due = patch.dueDate === undefined ? undefined : checkDate(patch.dueDate);
  if (due !== undefined) {
    sets.push("due_date = ?");
    params.push(due);
  }
  // Sem data, o horário não tem sentido: tirar a data também tira o horário.
  if (due === null) sets.push("due_time = NULL");
  else if (patch.dueTime !== undefined) {
    sets.push("due_time = ?");
    params.push(checkTime(patch.dueTime));
  }
  if (patch.projectId !== undefined) {
    sets.push("project_id = ?");
    params.push(patch.projectId);
  }
  // Sem data não há quando lembrar. Mudar a data, o horário ou a antecedência rearma o aviso.
  if (due === null) sets.push("remind_minutes_before = NULL");
  else if (patch.remindMinutesBefore !== undefined) {
    sets.push("remind_minutes_before = ?");
    params.push(checkRemind(patch.remindMinutesBefore));
  }
  if (due !== undefined || patch.dueTime !== undefined || patch.remindMinutesBefore !== undefined) sets.push("notified_at = NULL");
  if (patch.recurrence !== undefined) {
    if (patch.recurrence !== null && !RECURRENCES.includes(patch.recurrence)) throw new ValidationError("Repetição inválida.");
    // Repetir exige data: sem ela não há de onde contar a próxima ocorrência.
    sets.push("recurrence = ?");
    params.push(due === null ? null : patch.recurrence);
  } else if (due === null) sets.push("recurrence = NULL");
  if (!sets.length) return;
  sets.push("updated_at = ?");
  params.push(nowIso(), id);
  await getDb().execute(`UPDATE tasks SET ${sets.join(", ")} WHERE id = ?`, params);
  emitChange("tasks");
}

/**
 * Conclui ou reabre uma tarefa. Concluir uma recorrente cria a próxima ocorrência na mesma transação;
 * reabrir apaga essa ocorrência, salvo se ela já tiver sido concluída (aí a série segue por ela e
 * esta deixa de repetir, para não haver duas séries).
 */
export async function setTaskDone(id: string, done: boolean, ref = today()): Promise<void> {
  const [t] = await getDb().select<Row>("SELECT t.*, NULL AS project_title FROM tasks t WHERE t.id = ?", [id]);
  const now = nowIso();
  if (done && t && !t.done_at && t.recurrence && t.due_date && RECURRENCES.includes(t.recurrence as Recurrence)) {
    const nextId = newId();
    const due = nextOccurrence(t.due_date, t.recurrence as Recurrence, ref);
    await getDb().transaction([
      {
        sql: `INSERT INTO tasks (id, title, notes, priority, due_date, due_time, remind_minutes_before, recurrence, project_id, position, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE due_date = ?), ?, ?)`,
        params: [nextId, t.title, t.notes, t.priority, due, t.due_time, t.remind_minutes_before, t.recurrence, t.project_id, due, now, now],
      },
      {
        sql: "INSERT INTO entity_tags (entity_type, entity_id, tag_id) SELECT 'task', ?, tag_id FROM entity_tags WHERE entity_type = 'task' AND entity_id = ?",
        params: [nextId, id],
      },
      // A próxima ocorrência recebe as mesmas etapas, todas por fazer (uma lista de conferência que se repete).
      {
        sql: `INSERT INTO task_steps (id, task_id, title, done_at, position, created_at)
              SELECT lower(hex(randomblob(16))), ?, title, NULL, position, ? FROM task_steps WHERE task_id = ?`,
        params: [nextId, now, id],
      },
      // E as mesmas relações (matéria, página, documento…).
      {
        sql: `INSERT OR IGNORE INTO relations (id, source, a_type, a_id, b_type, b_id, created_at)
              SELECT lower(hex(randomblob(16))), source, 'task', ?, b_type, b_id, ? FROM relations WHERE a_type = 'task' AND a_id = ?
              UNION ALL
              SELECT lower(hex(randomblob(16))), source, a_type, a_id, 'task', ?, ? FROM relations WHERE b_type = 'task' AND b_id = ?`,
        params: [nextId, now, id, nextId, now, id],
      },
      { sql: "UPDATE tasks SET done_at = ?, next_task_id = ?, updated_at = ? WHERE id = ?", params: [now, nextId, now, id] },
    ]);
  } else if (!done && t?.next_task_id) {
    const [next] = await getDb().select<{ done_at: string | null }>("SELECT done_at FROM tasks WHERE id = ?", [t.next_task_id]);
    const seriesMoved = !!next?.done_at;
    await getDb().transaction([
      ...(next && !seriesMoved ? [{ sql: "DELETE FROM tasks WHERE id = ?", params: [t.next_task_id] }] : []),
      { sql: `UPDATE tasks SET done_at = NULL, next_task_id = NULL, updated_at = ?${seriesMoved ? ", recurrence = NULL" : ""} WHERE id = ?`, params: [now, id] },
    ]);
  } else {
    await getDb().execute("UPDATE tasks SET done_at = ?, updated_at = ? WHERE id = ?", [done ? now : null, now, id]);
  }
  emitChange("tasks");
}

/** Move a tarefa para outro dia (ou remove a data com `null`), colocando-a no fim da lista. */
export async function moveTask(id: string, date: string | null): Promise<void> {
  const due = checkDate(date);
  const pos = await getDb().select<{ p: number | null }>("SELECT MAX(position) AS p FROM tasks WHERE due_date IS ?", [due]);
  // Mudar de dia mantém o horário; tirar a data o remove.
  await getDb().execute(`UPDATE tasks SET due_date = ?, notified_at = NULL, position = ?, updated_at = ?${due ? "" : ", due_time = NULL, remind_minutes_before = NULL"} WHERE id = ?`, [
    due,
    Number(pos[0]?.p ?? 0) + 1,
    nowIso(),
    id,
  ]);
  emitChange("tasks");
}

/**
 * Move várias tarefas de uma vez, numa transação só (ex.: "Trazer para hoje"). Devolve as datas
 * anteriores, na forma aceita por esta mesma função, para desfazer.
 */
export async function moveTasks(moves: { id: string; date: string | null }[]): Promise<{ id: string; date: string | null }[]> {
  if (!moves.length) return [];
  const ids = moves.map((m) => m.id);
  const before = await getDb().select<{ id: string; due_date: string | null }>(
    `SELECT id, due_date FROM tasks WHERE id IN (${ids.map(() => "?").join(",")})`,
    ids,
  );
  const now = nowIso();
  await getDb().transaction(
    moves.map((m) => {
      const due = checkDate(m.date);
      return {
        sql: `UPDATE tasks SET due_date = ?, notified_at = NULL, position = (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE due_date IS ?), updated_at = ?${due ? "" : ", due_time = NULL, remind_minutes_before = NULL"} WHERE id = ?`,
        params: [due, due, now, m.id],
      };
    }),
  );
  emitChange("tasks");
  return before.map((r) => ({ id: r.id, date: r.due_date }));
}

/** Instante (ms) em que o lembrete de uma tarefa deve disparar, ou null se ela não tem lembrete. */
export function taskReminderAt(t: Pick<Task, "dueDate" | "dueTime" | "remindMinutesBefore">): number | null {
  if (!t.dueDate || t.remindMinutesBefore == null) return null;
  return parseLocalDateTime(`${t.dueDate}T${t.dueTime ?? DEFAULT_REMINDER_TIME}`).getTime() - t.remindMinutesBefore * 60_000;
}

/** Tarefas pendentes cujo lembrete já deveria ter disparado e ainda não foi avisado. */
export async function dueTaskReminders(now = new Date()): Promise<Task[]> {
  const rows = await getDb().select<Row>(
    `${SELECT} WHERE t.done_at IS NULL AND t.notified_at IS NULL AND t.remind_minutes_before IS NOT NULL AND t.due_date IS NOT NULL`,
  );
  return rows.map(toTask).filter((t) => (taskReminderAt(t) ?? Infinity) <= now.getTime());
}

export async function markTaskNotified(id: string): Promise<void> {
  await getDb().execute("UPDATE tasks SET notified_at = ? WHERE id = ?", [nowIso(), id]);
}

/* ───────────── Etapas (subtarefas) ───────────── */

export interface TaskStep {
  id: string;
  taskId: string;
  title: string;
  doneAt: string | null;
  position: number;
}

export async function listSteps(taskId: string): Promise<TaskStep[]> {
  const rows = await getDb().select<{ id: string; task_id: string; title: string; done_at: string | null; position: number }>(
    "SELECT * FROM task_steps WHERE task_id = ? ORDER BY position, created_at",
    [taskId],
  );
  return rows.map((r) => ({ id: r.id, taskId: r.task_id, title: r.title, doneAt: r.done_at, position: Number(r.position) }));
}

export async function addStep(taskId: string, title: string): Promise<string> {
  const id = newId();
  await getDb().execute(
    "INSERT INTO task_steps (id, task_id, title, position, created_at) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM task_steps WHERE task_id = ?), ?)",
    [id, taskId, requireText(title, "Etapa", 300), taskId, nowIso()],
  );
  emitChange("tasks");
  return id;
}

export async function setStepDone(id: string, done: boolean): Promise<void> {
  await getDb().execute("UPDATE task_steps SET done_at = ? WHERE id = ?", [done ? nowIso() : null, id]);
  emitChange("tasks");
}

export async function renameStep(id: string, title: string): Promise<void> {
  await getDb().execute("UPDATE task_steps SET title = ? WHERE id = ?", [requireText(title, "Etapa", 300), id]);
  emitChange("tasks");
}

export async function deleteStep(id: string): Promise<void> {
  await getDb().execute("DELETE FROM task_steps WHERE id = ?", [id]);
  emitChange("tasks");
}

/** Reordena as etapas de uma tarefa na ordem dada, numa transação. */
export async function reorderSteps(ids: string[]): Promise<void> {
  await getDb().transaction(ids.map((id, i) => ({ sql: "UPDATE task_steps SET position = ? WHERE id = ?", params: [i + 1, id] })));
  emitChange("tasks");
}

export async function deleteTask(id: string): Promise<void> {
  await getDb().execute("DELETE FROM tasks WHERE id = ?", [id]);
  emitChange("tasks");
}

export async function progressOn(date: string): Promise<{ done: number; total: number }> {
  const rows = await getDb().select<{ total: number; done: number }>(
    "SELECT COUNT(*) AS total, COALESCE(SUM(done_at IS NOT NULL), 0) AS done FROM tasks WHERE due_date = ?",
    [date],
  );
  return { done: Number(rows[0]?.done ?? 0), total: Number(rows[0]?.total ?? 0) };
}
