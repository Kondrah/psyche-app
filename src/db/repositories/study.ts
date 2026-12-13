/**
 * Repositório de Estudos. Sessões planejadas podem gerar uma tarefa: a tarefa vive na tabela
 * `tasks` (aparece em Hoje e Semana) e a sessão guarda só `task_id`, mais uma relação
 * tarefa ↔ matéria. Assim o mesmo compromisso nunca existe em duas cópias independentes.
 */
import { getDb, SqlValue, Statement } from "../client";
import { emitChange } from "../../lib/events";
import { addDays, isValidLocalDate, today, toLocalDate } from "../../lib/dates";
import { Grade, schedule, SrsConfig, DEFAULT_SRS } from "../../lib/srs";
import { Algorithm, fsrsDue, fsrsNext, FsrsState, replay } from "../../lib/fsrs";
import { bool, clampPriority, newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { Priority } from "../../types/models";
import { linkEntities } from "./relations";
import { createTask, deleteTask, getTask, moveTask, setTaskDone, updateTask } from "./tasks";
import { getSetting, setSetting } from "./settings";

const db = () => getDb();
const changed = () => emitChange("study");

/** Identificações discretas de matéria: tons dessaturados, legíveis no escuro. */
export const SUBJECT_COLORS: Record<string, string> = {
  ochre: "#b58c3c",
  slate: "#4f88cc",
  sage: "#7f9c73",
  clay: "#b06f5a",
  plum: "#8a6f9e",
  stone: "#8d8a84",
};

/* ───────────── Matérias ───────────── */

export interface Subject {
  id: string;
  name: string;
  description: string;
  color: string;
  objectives: string;
  bibliography: string;
  weeklyGoalMinutes: number | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SubjectRow {
  id: string;
  name: string;
  description: string;
  color: string;
  objectives: string;
  bibliography: string;
  weekly_goal_minutes: number | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

const toSubject = (r: SubjectRow): Subject => ({
  id: r.id,
  name: r.name,
  description: r.description,
  color: r.color in SUBJECT_COLORS ? r.color : "ochre",
  objectives: r.objectives,
  bibliography: r.bibliography,
  weeklyGoalMinutes: r.weekly_goal_minutes == null ? null : Number(r.weekly_goal_minutes),
  archivedAt: r.archived_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function listSubjects(includeArchived = false): Promise<Subject[]> {
  const rows = await db().select<SubjectRow>(
    `SELECT * FROM study_subjects ${includeArchived ? "" : "WHERE archived_at IS NULL"} ORDER BY archived_at IS NOT NULL, position, name COLLATE NOCASE`,
  );
  return rows.map(toSubject);
}

export async function getSubject(id: string): Promise<Subject | null> {
  const rows = await db().select<SubjectRow>("SELECT * FROM study_subjects WHERE id = ?", [id]);
  return rows[0] ? toSubject(rows[0]) : null;
}

const checkGoal = (m: number | null | undefined) => {
  if (m == null) return null;
  const n = Math.round(Number(m));
  if (!Number.isFinite(n) || n < 0 || n > 10_000) throw new ValidationError("Meta semanal inválida.");
  return n || null;
};

export async function createSubject(input: { name: string; description?: string; color?: string; weeklyGoalMinutes?: number | null }): Promise<string> {
  const id = newId();
  const now = nowIso();
  await db().execute(
    `INSERT INTO study_subjects (id, name, description, color, weekly_goal_minutes, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM study_subjects), ?, ?)`,
    [
      id,
      requireText(input.name, "Nome da matéria", 120),
      optionalText(input.description, 5000),
      input.color && input.color in SUBJECT_COLORS ? input.color : "ochre",
      checkGoal(input.weeklyGoalMinutes),
      now,
      now,
    ],
  );
  changed();
  return id;
}

export type SubjectPatch = Partial<Pick<Subject, "name" | "description" | "color" | "objectives" | "bibliography" | "weeklyGoalMinutes">>;

export async function updateSubject(id: string, patch: SubjectPatch): Promise<void> {
  const cols: [keyof SubjectPatch, string, (v: never) => SqlValue][] = [
    ["name", "name", (v: string) => requireText(v, "Nome da matéria", 120)],
    ["description", "description", (v: string) => optionalText(v, 20_000)],
    ["color", "color", (v: string) => (v in SUBJECT_COLORS ? v : "ochre")],
    ["objectives", "objectives", (v: string) => optionalText(v, 20_000)],
    ["bibliography", "bibliography", (v: string) => optionalText(v, 50_000)],
    ["weeklyGoalMinutes", "weekly_goal_minutes", (v: number | null) => checkGoal(v)],
  ];
  const sets: string[] = [];
  const params: SqlValue[] = [];
  for (const [k, col, fn] of cols) {
    if (patch[k] === undefined) continue;
    sets.push(`${col} = ?`);
    params.push(fn(patch[k] as never));
  }
  if (!sets.length) return;
  sets.push("updated_at = ?");
  params.push(nowIso(), id);
  await db().execute(`UPDATE study_subjects SET ${sets.join(", ")} WHERE id = ?`, params);
  changed();
}

export async function setSubjectArchived(id: string, archived: boolean): Promise<void> {
  await db().execute("UPDATE study_subjects SET archived_at = ? WHERE id = ?", [archived ? nowIso() : null, id]);
  changed();
}

/** Exclui a matéria com seus conteúdos, cartões e sessões. Tarefas geradas permanecem em Hoje/Semana. */
export async function deleteSubject(id: string): Promise<void> {
  await db().execute("DELETE FROM study_subjects WHERE id = ?", [id]);
  changed();
}

/* ───────────── Conteúdos (módulo → unidade → tópico) ───────────── */

export type TopicLevel = "module" | "unit" | "topic";
export type TopicStatus = "todo" | "doing" | "done";

export interface Topic {
  id: string;
  subjectId: string;
  parentId: string | null;
  title: string;
  level: TopicLevel;
  status: TopicStatus;
  position: number;
  doneAt: string | null;
}

interface TopicRow {
  id: string;
  subject_id: string;
  parent_id: string | null;
  title: string;
  level: TopicLevel;
  status: TopicStatus;
  position: number;
  done_at: string | null;
}

const toTopic = (r: TopicRow): Topic => ({
  id: r.id,
  subjectId: r.subject_id,
  parentId: r.parent_id,
  title: r.title,
  level: r.level,
  status: r.status,
  position: Number(r.position),
  doneAt: r.done_at,
});

export async function listTopics(subjectId?: string): Promise<Topic[]> {
  const rows = await db().select<TopicRow>(
    `SELECT * FROM study_topics ${subjectId ? "WHERE subject_id = ?" : ""} ORDER BY position, created_at`,
    subjectId ? [subjectId] : [],
  );
  return rows.map(toTopic);
}

export async function createTopic(subjectId: string, title: string, level: TopicLevel, parentId: string | null = null): Promise<string> {
  const id = newId();
  await db().execute(
    `INSERT INTO study_topics (id, subject_id, parent_id, title, level, position, created_at)
     VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM study_topics WHERE subject_id = ? AND parent_id IS ?), ?)`,
    [id, subjectId, parentId, requireText(title, "Título do conteúdo", 200), level, subjectId, parentId, nowIso()],
  );
  changed();
  return id;
}

export async function updateTopic(id: string, patch: { title?: string; status?: TopicStatus }): Promise<void> {
  if (patch.title !== undefined) await db().execute("UPDATE study_topics SET title = ? WHERE id = ?", [requireText(patch.title, "Título", 200), id]);
  if (patch.status)
    await db().execute("UPDATE study_topics SET status = ?, done_at = ? WHERE id = ?", [patch.status, patch.status === "done" ? nowIso() : null, id]);
  changed();
}

/** Troca a posição com o irmão anterior (-1) ou seguinte (+1). */
export async function moveTopic(id: string, dir: -1 | 1): Promise<void> {
  const [t] = await db().select<TopicRow>("SELECT * FROM study_topics WHERE id = ?", [id]);
  if (!t) return;
  const siblings = (
    await db().select<TopicRow>("SELECT * FROM study_topics WHERE subject_id = ? AND parent_id IS ? ORDER BY position, created_at", [t.subject_id, t.parent_id])
  ).map(toTopic);
  const i = siblings.findIndex((s) => s.id === id);
  const j = i + dir;
  if (j < 0 || j >= siblings.length) return;
  // Renumera todos os irmãos (com a troca) numa transação: a ordem nunca fica pela metade.
  const order = siblings.map((s) => s.id);
  [order[i], order[j]] = [order[j], order[i]];
  await db().transaction(order.map((sid, k) => ({ sql: "UPDATE study_topics SET position = ? WHERE id = ?", params: [k, sid] })));
  changed();
}

export async function deleteTopic(id: string): Promise<void> {
  await db().execute("DELETE FROM study_topics WHERE id = ?", [id]);
  changed();
}

/** Progresso por matéria: tópicos-folha concluídos / total (nós sem filhos). */
export async function topicProgress(): Promise<Map<string, { done: number; total: number }>> {
  const rows = await db().select<{ subject_id: string; total: number; done: number }>(
    `SELECT subject_id, COUNT(*) AS total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
     FROM study_topics t WHERE NOT EXISTS (SELECT 1 FROM study_topics c WHERE c.parent_id = t.id) GROUP BY subject_id`,
  );
  return new Map(rows.map((r) => [r.subject_id, { done: Number(r.done ?? 0), total: Number(r.total) }]));
}

/* ───────────── Sessões ───────────── */

export interface StudySession {
  id: string;
  subjectId: string | null;
  topicId: string | null;
  status: "planned" | "done";
  date: string;
  plannedMinutes: number | null;
  priority: Priority;
  goal: string;
  mode: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  notes: string;
  taskId: string | null;
  taskDone: boolean;
}

interface SessionRow {
  id: string;
  subject_id: string | null;
  topic_id: string | null;
  status: "planned" | "done";
  date: string;
  planned_minutes: number | null;
  priority: number;
  goal: string;
  mode: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  notes: string;
  task_id: string | null;
  task_done: string | null;
}

const toSession = (r: SessionRow): StudySession => ({
  id: r.id,
  subjectId: r.subject_id,
  topicId: r.topic_id,
  status: r.status,
  date: r.date,
  plannedMinutes: r.planned_minutes == null ? null : Number(r.planned_minutes),
  priority: clampPriority(r.priority),
  goal: r.goal,
  mode: r.mode,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  durationSeconds: r.duration_seconds == null ? null : Number(r.duration_seconds),
  notes: r.notes,
  taskId: r.task_id,
  taskDone: !!r.task_done,
});

const SESSION_SELECT = `SELECT s.*, t.done_at AS task_done FROM study_sessions s LEFT JOIN tasks t ON t.id = s.task_id`;

export async function listSessions(f: { from?: string; to?: string; status?: "planned" | "done"; subjectId?: string; limit?: number } = {}): Promise<StudySession[]> {
  const where: string[] = [];
  const p: SqlValue[] = [];
  if (f.from) (where.push("s.date >= ?"), p.push(f.from));
  if (f.to) (where.push("s.date <= ?"), p.push(f.to));
  if (f.status) (where.push("s.status = ?"), p.push(f.status));
  if (f.subjectId) (where.push("s.subject_id = ?"), p.push(f.subjectId));
  const order = f.status === "planned" ? "s.date ASC, s.priority DESC" : "s.date DESC, s.started_at DESC";
  const rows = await db().select<SessionRow>(
    `${SESSION_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order}${f.limit ? ` LIMIT ${Math.floor(f.limit)}` : ""}`,
    p,
  );
  return rows.map(toSession);
}

export async function getSession(id: string): Promise<StudySession | null> {
  const rows = await db().select<SessionRow>(`${SESSION_SELECT} WHERE s.id = ?`, [id]);
  return rows[0] ? toSession(rows[0]) : null;
}

export interface PlanInput {
  subjectId: string;
  topicId?: string | null;
  date: string;
  plannedMinutes?: number | null;
  priority?: Priority;
  goal?: string;
  /** Cria uma tarefa vinculada (aparece em Hoje e Semana). */
  createTask?: boolean;
}

async function taskTitle(subjectId: string, topicId: string | null | undefined): Promise<string> {
  const s = await getSubject(subjectId);
  const t = topicId ? (await db().select<{ title: string }>("SELECT title FROM study_topics WHERE id = ?", [topicId]))[0] : null;
  return `Estudar ${s?.name ?? "matéria"}${t ? ` — ${t.title}` : ""}`;
}

export async function planSession(input: PlanInput): Promise<string> {
  if (!isValidLocalDate(input.date)) throw new ValidationError("Data inválida.");
  if (!(await getSubject(input.subjectId))) throw new ValidationError("Escolha uma matéria.");
  const minutes = input.plannedMinutes == null ? null : Math.max(5, Math.min(600, Math.round(input.plannedMinutes)));
  const id = newId();
  const now = nowIso();
  let taskId: string | null = null;
  if (input.createTask) {
    const task = await createTask({
      title: await taskTitle(input.subjectId, input.topicId),
      dueDate: input.date,
      priority: clampPriority(input.priority),
      notes: [input.goal, minutes ? `Duração prevista: ${minutes} min` : ""].filter(Boolean).join("\n"),
    });
    taskId = task.id;
    await linkEntities({ type: "task", id: task.id }, { type: "subject", id: input.subjectId });
  }
  await db().execute(
    `INSERT INTO study_sessions (id, subject_id, topic_id, status, date, planned_minutes, priority, goal, task_id, created_at, updated_at)
     VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.subjectId, input.topicId ?? null, input.date, minutes, clampPriority(input.priority), optionalText(input.goal, 2000), taskId, now, now],
  );
  changed();
  return id;
}

export async function updatePlannedSession(id: string, input: Omit<PlanInput, "createTask">): Promise<void> {
  const s = await getSession(id);
  if (!s) throw new ValidationError("Sessão não encontrada.");
  if (!isValidLocalDate(input.date)) throw new ValidationError("Data inválida.");
  await db().execute(
    `UPDATE study_sessions SET subject_id = ?, topic_id = ?, date = ?, planned_minutes = ?, priority = ?, goal = ?, updated_at = ? WHERE id = ?`,
    [input.subjectId, input.topicId ?? null, input.date, input.plannedMinutes ?? null, clampPriority(input.priority), optionalText(input.goal, 2000), nowIso(), id],
  );
  if (s.taskId && (await getTask(s.taskId))) {
    await updateTask(s.taskId, { title: await taskTitle(input.subjectId, input.topicId), dueDate: input.date, priority: clampPriority(input.priority) });
  }
  changed();
}

/** Reagenda a sessão; a tarefa vinculada acompanha a nova data. */
export async function moveSession(id: string, date: string): Promise<void> {
  if (!isValidLocalDate(date)) throw new ValidationError("Data inválida.");
  const s = await getSession(id);
  if (!s) return;
  await db().execute("UPDATE study_sessions SET date = ?, updated_at = ? WHERE id = ?", [date, nowIso(), id]);
  if (s.taskId && (await getTask(s.taskId))) await moveTask(s.taskId, date);
  changed();
}

/** Exclui a sessão. A tarefa gerada por ela também é removida se ainda não foi concluída. */
export async function deleteSession(id: string): Promise<void> {
  const s = await getSession(id);
  if (!s) return;
  await db().execute("DELETE FROM study_sessions WHERE id = ?", [id]);
  if (s.taskId && !s.taskDone && (await getTask(s.taskId))) await deleteTask(s.taskId);
  changed();
}

export interface RecordInput {
  subjectId: string | null;
  topicId?: string | null;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  mode?: string | null;
  notes?: string;
  goal?: string;
  /** Sessão planejada que esta realização cumpre. */
  plannedId?: string | null;
  topicDone?: boolean;
}

/** Registra uma sessão realizada (pelo cronômetro ou manualmente). */
export async function recordSession(input: RecordInput): Promise<string> {
  const secs = Math.round(input.durationSeconds);
  if (!Number.isFinite(secs) || secs < 60) throw new ValidationError("A sessão precisa ter pelo menos 1 minuto de estudo.");
  if (secs > 16 * 3600) throw new ValidationError("Duração acima de 16 horas: confira o horário de término.");
  const date = toLocalDate(new Date(input.startedAt));
  const now = nowIso();
  let id = input.plannedId ?? null;
  if (id) {
    const planned = await getSession(id);
    if (!planned || planned.status !== "planned") id = null;
    else {
      await db().execute(
        `UPDATE study_sessions SET status = 'done', subject_id = ?, topic_id = ?, date = ?, mode = ?, started_at = ?, ended_at = ?,
           duration_seconds = ?, notes = ?, goal = COALESCE(NULLIF(?, ''), goal), updated_at = ? WHERE id = ?`,
        [input.subjectId, input.topicId ?? null, date, input.mode ?? null, input.startedAt, input.endedAt, secs, optionalText(input.notes, 20_000), input.goal ?? "", now, id],
      );
      if (planned.taskId && (await getTask(planned.taskId))) await setTaskDone(planned.taskId, true);
    }
  }
  if (!id) {
    id = newId();
    await db().execute(
      `INSERT INTO study_sessions (id, subject_id, topic_id, status, date, goal, mode, started_at, ended_at, duration_seconds, notes, created_at, updated_at)
       VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.subjectId, input.topicId ?? null, date, optionalText(input.goal, 2000), input.mode ?? null, input.startedAt, input.endedAt, secs, optionalText(input.notes, 20_000), now, now],
    );
  }
  if (input.topicDone && input.topicId) await updateTopic(input.topicId, { status: "done" });
  changed();
  return id;
}

export async function updateSessionNotes(id: string, notes: string): Promise<void> {
  await db().execute("UPDATE study_sessions SET notes = ?, updated_at = ? WHERE id = ?", [optionalText(notes, 20_000), nowIso(), id]);
  changed();
}

/** Minutos estudados por matéria no intervalo (inclusive). */
export async function minutesBySubject(from: string, to: string): Promise<Map<string | null, number>> {
  const rows = await db().select<{ subject_id: string | null; secs: number }>(
    "SELECT subject_id, SUM(duration_seconds) AS secs FROM study_sessions WHERE status = 'done' AND date BETWEEN ? AND ? GROUP BY subject_id",
    [from, to],
  );
  return new Map(rows.map((r) => [r.subject_id, Number(r.secs ?? 0) / 60]));
}

/** Minutos estudados por dia no intervalo. */
export async function minutesByDay(from: string, to: string): Promise<Map<string, number>> {
  const rows = await db().select<{ date: string; secs: number }>(
    "SELECT date, SUM(duration_seconds) AS secs FROM study_sessions WHERE status = 'done' AND date BETWEEN ? AND ? GROUP BY date",
    [from, to],
  );
  return new Map(rows.map((r) => [r.date, Number(r.secs ?? 0) / 60]));
}

/* ───────────── Metas ───────────── */

export interface StudyGoals {
  dailyMinutes: number | null;
  weeklyMinutes: number | null;
}

const GOALS_KEY = "study.goals";

export const getStudyGoals = () => getSetting<StudyGoals>(GOALS_KEY, { dailyMinutes: null, weeklyMinutes: null });

export async function setStudyGoals(g: StudyGoals): Promise<void> {
  await setSetting(GOALS_KEY, { dailyMinutes: checkGoal(g.dailyMinutes), weeklyMinutes: checkGoal(g.weeklyMinutes) });
  changed();
}

/* ───────────── Cartões e revisão espaçada ───────────── */

export interface StudyCard {
  id: string;
  subjectId: string;
  topicId: string | null;
  front: string;
  back: string;
  ease: number;
  interval: number;
  reps: number;
  lapses: number;
  dueDate: string;
  suspended: boolean;
  createdAt: string;
}

interface CardRow {
  id: string;
  subject_id: string;
  topic_id: string | null;
  front: string;
  back: string;
  ease: number;
  interval_days: number;
  reps: number;
  lapses: number;
  due_date: string;
  suspended: number;
  created_at: string;
  fsrs?: string | null;
}

const toCard = (r: CardRow): StudyCard => ({
  id: r.id,
  subjectId: r.subject_id,
  topicId: r.topic_id,
  front: r.front,
  back: r.back,
  ease: Number(r.ease),
  interval: Number(r.interval_days),
  reps: Number(r.reps),
  lapses: Number(r.lapses),
  dueDate: r.due_date,
  suspended: bool(r.suspended),
  createdAt: r.created_at,
});

export async function listCards(f: { subjectId?: string; dueOn?: string; includeSuspended?: boolean } = {}): Promise<StudyCard[]> {
  const where: string[] = [];
  const p: SqlValue[] = [];
  if (f.subjectId) (where.push("c.subject_id = ?"), p.push(f.subjectId));
  if (f.dueOn) (where.push("c.due_date <= ?"), p.push(f.dueOn));
  if (!f.includeSuspended) where.push("c.suspended = 0");
  // Cartões de matérias arquivadas não entram na fila de revisão.
  if (f.dueOn) where.push("EXISTS (SELECT 1 FROM study_subjects s WHERE s.id = c.subject_id AND s.archived_at IS NULL)");
  const rows = await db().select<CardRow>(
    `SELECT c.* FROM study_cards c ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.due_date, c.created_at`,
    p,
  );
  return rows.map(toCard);
}

export async function dueCountBySubject(on = today()): Promise<Map<string, number>> {
  const rows = await db().select<{ subject_id: string; n: number }>(
    "SELECT subject_id, COUNT(*) AS n FROM study_cards WHERE suspended = 0 AND due_date <= ? GROUP BY subject_id",
    [on],
  );
  return new Map(rows.map((r) => [r.subject_id, Number(r.n)]));
}

export async function createCard(input: { subjectId: string; topicId?: string | null; front: string; back: string }): Promise<string> {
  const id = newId();
  const now = nowIso();
  await db().execute(
    `INSERT INTO study_cards (id, subject_id, topic_id, front, back, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.subjectId, input.topicId ?? null, requireText(input.front, "Pergunta", 4000), optionalText(input.back, 10_000), today(), now, now],
  );
  changed();
  return id;
}

export async function updateCard(id: string, patch: { front?: string; back?: string; topicId?: string | null; suspended?: boolean }): Promise<void> {
  const sets: string[] = [];
  const p: SqlValue[] = [];
  if (patch.front !== undefined) (sets.push("front = ?"), p.push(requireText(patch.front, "Pergunta", 4000)));
  if (patch.back !== undefined) (sets.push("back = ?"), p.push(optionalText(patch.back, 10_000)));
  if (patch.topicId !== undefined) (sets.push("topic_id = ?"), p.push(patch.topicId));
  if (patch.suspended !== undefined) (sets.push("suspended = ?"), p.push(patch.suspended ? 1 : 0));
  if (!sets.length) return;
  sets.push("updated_at = ?");
  p.push(nowIso(), id);
  await db().execute(`UPDATE study_cards SET ${sets.join(", ")} WHERE id = ?`, p);
  changed();
}

export async function deleteCard(id: string): Promise<void> {
  await db().execute("DELETE FROM study_cards WHERE id = ?", [id]);
  changed();
}

/** Dias inteiros entre duas datas locais (YYYY-MM-DD). */
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000);

/** Algoritmo de revisão escolhido em Configurações (SM-2 por padrão). */
export const getAlgorithm = () => getSetting<Algorithm>("study.algorithm", "sm2");

const parseFsrs = (json: string | null | undefined): FsrsState | null => {
  if (!json) return null;
  try {
    return JSON.parse(json) as FsrsState;
  } catch {
    return null;
  }
};

/**
 * Registra a resposta e agenda a próxima revisão. Os dois estados (SM-2 e FSRS) avançam juntos;
 * a data da próxima revisão segue o algoritmo escolhido.
 */
export async function reviewCard(id: string, grade: Grade, now = new Date(), cfg: SrsConfig = DEFAULT_SRS, algorithm?: Algorithm): Promise<StudyCard> {
  const [row] = await db().select<CardRow>("SELECT * FROM study_cards WHERE id = ?", [id]);
  if (!row) throw new ValidationError("Cartão não encontrado.");
  const alg = algorithm ?? (await getAlgorithm());
  const c = toCard(row);
  const next = schedule({ ease: c.ease, interval: c.interval, reps: c.reps, lapses: c.lapses }, grade, cfg);
  const date = toLocalDate(now);
  // FSRS: parte do estado guardado; sem ele (cartão revisado antes da v22), refaz o histórico.
  let prevF = parseFsrs(row.fsrs);
  if (!prevF && c.reps + c.lapses > 0) prevF = replay(await reviewHistory(id)).fsrs;
  const f = fsrsNext(prevF, grade, now);
  const due = alg === "fsrs" ? fsrsDue(f) : addDays(date, next.interval);
  const interval = alg === "fsrs" ? f.scheduledDays : next.interval;
  // Dados para reprocessamento: estado antes da resposta e dias decorridos.
  const [prev] = await db().select<{ date: string }>("SELECT date FROM study_reviews WHERE card_id = ? ORDER BY reviewed_at DESC LIMIT 1", [id]);
  const state = c.reps === 0 ? (c.lapses > 0 ? "relearning" : "new") : "review";
  const elapsed = prev ? Math.max(0, daysBetween(prev.date, date)) : 0;
  await db().transaction([
    {
      sql: "UPDATE study_cards SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_date = ?, fsrs = ?, updated_at = ? WHERE id = ?",
      params: [next.ease, next.interval, next.reps, next.lapses, due, JSON.stringify(f), now.toISOString(), id],
    },
    {
      sql: `INSERT INTO study_reviews (id, card_id, reviewed_at, date, grade, interval_after, ease_after, state, elapsed_days, scheduled_days, due_before)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [newId(), id, now.toISOString(), date, grade, interval, next.ease, state, elapsed, c.interval, c.dueDate],
    },
  ]);
  changed();
  return { ...c, ...next, interval, dueDate: due };
}

async function reviewHistory(id: string): Promise<{ reviewedAt: string; grade: Grade }[]> {
  const rows = await db().select<{ reviewed_at: string; grade: number }>("SELECT reviewed_at, grade FROM study_reviews WHERE card_id = ? ORDER BY reviewed_at", [id]);
  return rows.map((r) => ({ reviewedAt: r.reviewed_at, grade: Number(r.grade) as Grade }));
}

/**
 * Troca o algoritmo e reprocessa o histórico de todos os cartões: refaz SM-2 e FSRS a partir das
 * revisões registradas e põe cada cartão na data do algoritmo escolhido. Uma só transação.
 */
export async function setAlgorithm(alg: Algorithm): Promise<number> {
  const cards = await db().select<{ id: string }>("SELECT id FROM study_cards");
  const stmts: Statement[] = [];
  for (const { id } of cards) {
    const hist = await reviewHistory(id);
    if (!hist.length) continue;
    const r = replay(hist);
    const due = alg === "fsrs" && r.fsrs ? fsrsDue(r.fsrs) : r.sm2.due!;
    stmts.push({
      sql: "UPDATE study_cards SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_date = ?, fsrs = ? WHERE id = ?",
      params: [r.sm2.ease, r.sm2.interval, r.sm2.reps, r.sm2.lapses, due, r.fsrs ? JSON.stringify(r.fsrs) : null, id],
    });
  }
  stmts.push({ sql: "INSERT INTO settings (key, value) VALUES ('study.algorithm', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", params: [JSON.stringify(alg)] });
  await db().transaction(stmts);
  changed();
  emitChange("settings");
  return stmts.length - 1;
}

export async function reviewsByDay(from: string, to: string): Promise<{ date: string; total: number; remembered: number }[]> {
  const rows = await db().select<{ date: string; total: number; ok: number }>(
    "SELECT date, COUNT(*) AS total, SUM(CASE WHEN grade > 0 THEN 1 ELSE 0 END) AS ok FROM study_reviews WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date",
    [from, to],
  );
  return rows.map((r) => ({ date: r.date, total: Number(r.total), remembered: Number(r.ok ?? 0) }));
}

export async function cardHistory(cardId: string): Promise<{ date: string; grade: Grade; interval: number }[]> {
  const rows = await db().select<{ date: string; grade: number; interval_after: number }>(
    "SELECT date, grade, interval_after FROM study_reviews WHERE card_id = ? ORDER BY reviewed_at DESC LIMIT 20",
    [cardId],
  );
  return rows.map((r) => ({ date: r.date, grade: Number(r.grade) as Grade, interval: Number(r.interval_after) }));
}

export async function topicsDoneBetween(fromIso: string, toIso: string): Promise<number> {
  const [r] = await db().select<{ n: number }>("SELECT COUNT(*) AS n FROM study_topics WHERE done_at BETWEEN ? AND ?", [fromIso, toIso]);
  return Number(r?.n ?? 0);
}


/** Prazos relacionados a alguma matéria (prazos acadêmicos) no intervalo de datas locais. */
export async function academicDeadlines(from: string, to: string): Promise<{ id: string; title: string; dueAt: string; doneAt: string | null; subjectId: string }[]> {
  return db().select(
    `SELECT d.id, d.title, d.due_at AS dueAt, d.done_at AS doneAt,
            CASE WHEN r.a_type = 'subject' THEN r.a_id ELSE r.b_id END AS subjectId
     FROM deadlines d JOIN relations r
       ON (r.a_type = 'deadline' AND r.a_id = d.id AND r.b_type = 'subject') OR (r.b_type = 'deadline' AND r.b_id = d.id AND r.a_type = 'subject')
     WHERE substr(d.due_at, 1, 10) BETWEEN ? AND ? ORDER BY d.due_at`,
    [from, to],
  );
}
