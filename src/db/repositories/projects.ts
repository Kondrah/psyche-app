/**
 * Projetos: um resultado que exige mais de uma tarefa. As tarefas continuam sendo tarefas comuns
 * (aparecem na folha do dia e na Semana); o projeto só as reúne, mostra o progresso e aponta a
 * próxima ação. Excluir um projeto não apaga as tarefas: elas ficam sem projeto.
 */
import { getDb } from "../client";
import { isValidLocalDate } from "../../lib/dates";
import { emitChange } from "../../lib/events";
import { newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { Task } from "../../types/models";
import { tasksOfProject } from "./tasks";
import { createItem } from "./items";
import { linkEntities } from "./relations";

export type ProjectStatus = "active" | "paused" | "done";

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = { active: "Em andamento", paused: "Pausado", done: "Concluído" };

export interface Project {
  id: string;
  title: string;
  outcome: string;
  status: ProjectStatus;
  dueDate: string | null;
  createdAt: string;
  doneAt: string | null;
  /** Página de anotações do projeto (criada na primeira vez que é aberta). */
  notesItemId: string | null;
  total: number;
  done: number;
  overdue: number;
  /** Primeira tarefa pendente: a data mais próxima, depois a maior prioridade. */
  nextAction: { id: string; title: string; dueDate: string | null } | null;
}

interface Row {
  id: string;
  title: string;
  outcome: string;
  status: ProjectStatus;
  due_date: string | null;
  created_at: string;
  done_at: string | null;
  notes_item_id?: string | null;
  total: number;
  done: number;
  overdue: number;
  next_id: string | null;
  next_title: string | null;
  next_due: string | null;
}

const PENDING = "t.project_id = p.id AND t.done_at IS NULL";
const FIRST_PENDING = `FROM tasks t WHERE ${PENDING} ORDER BY (t.due_date IS NULL), t.due_date, t.priority DESC, t.position LIMIT 1`;

const SELECT = `SELECT p.*,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS total,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.done_at IS NOT NULL) AS done,
    (SELECT COUNT(*) FROM tasks t WHERE ${PENDING} AND t.due_date < ?) AS overdue,
    (SELECT t.id ${FIRST_PENDING}) AS next_id,
    (SELECT t.title ${FIRST_PENDING}) AS next_title,
    (SELECT t.due_date ${FIRST_PENDING}) AS next_due
  FROM projects p`;

const toProject = (r: Row): Project => ({
  id: r.id,
  title: r.title,
  outcome: r.outcome,
  status: r.status,
  dueDate: r.due_date,
  createdAt: r.created_at,
  doneAt: r.done_at,
  notesItemId: r.notes_item_id ?? null,
  total: Number(r.total),
  done: Number(r.done),
  overdue: Number(r.overdue),
  nextAction: r.next_id ? { id: r.next_id, title: r.next_title ?? "", dueDate: r.next_due } : null,
});

function checkDate(date: string | null | undefined): string | null {
  if (!date) return null;
  if (!isValidLocalDate(date)) throw new ValidationError("Data inválida.");
  return date;
}

/** Em andamento primeiro; dentro de cada situação, o prazo mais próximo, depois os mais recentes. */
export async function listProjects(ref: string): Promise<Project[]> {
  const rows = await getDb().select<Row>(
    `${SELECT} ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, (p.due_date IS NULL), p.due_date, p.created_at DESC`,
    [ref],
  );
  return rows.map(toProject);
}

export async function getProject(id: string, ref: string): Promise<Project | null> {
  const rows = await getDb().select<Row>(`${SELECT} WHERE p.id = ?`, [ref, id]);
  return rows[0] ? toProject(rows[0]) : null;
}

export async function createProject(input: { title: string; outcome?: string; dueDate?: string | null }): Promise<string> {
  const id = newId();
  const now = nowIso();
  await getDb().execute("INSERT INTO projects (id, title, outcome, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [
    id,
    requireText(input.title, "Nome do projeto", 200),
    optionalText(input.outcome, 5000),
    checkDate(input.dueDate),
    now,
    now,
  ]);
  emitChange("projects");
  return id;
}

export async function updateProject(id: string, patch: { title?: string; outcome?: string; dueDate?: string | null }): Promise<void> {
  const sets: string[] = [];
  const params: (string | null)[] = [];
  if (patch.title !== undefined) {
    sets.push("title = ?");
    params.push(requireText(patch.title, "Nome do projeto", 200));
  }
  if (patch.outcome !== undefined) {
    sets.push("outcome = ?");
    params.push(optionalText(patch.outcome, 5000));
  }
  if (patch.dueDate !== undefined) {
    sets.push("due_date = ?");
    params.push(checkDate(patch.dueDate));
  }
  if (!sets.length) return;
  await getDb().execute(`UPDATE projects SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`, [...params, nowIso(), id]);
  emitChange("projects");
}

export async function setProjectStatus(id: string, status: ProjectStatus): Promise<void> {
  const now = nowIso();
  await getDb().execute("UPDATE projects SET status = ?, done_at = ?, updated_at = ? WHERE id = ?", [status, status === "done" ? now : null, now, id]);
  emitChange("projects");
}

/** As tarefas ficam: só perdem o vínculo (ON DELETE SET NULL). */
export async function deleteProject(id: string): Promise<void> {
  await getDb().execute("DELETE FROM projects WHERE id = ?", [id]);
  emitChange("projects");
  emitChange("tasks");
}

/**
 * Página de notas do projeto: uma folha solta em Anotações, ligada ao projeto. Se ainda não existe
 * (ou foi apagada), é criada agora com o nome e o resultado esperado.
 */
export async function ensureProjectNotes(id: string): Promise<string> {
  const [p] = await getDb().select<{ title: string; outcome: string; notes_item_id: string | null }>("SELECT title, outcome, notes_item_id FROM projects WHERE id = ?", [id]);
  if (!p) throw new ValidationError("O projeto não existe mais.");
  if (p.notes_item_id) {
    const [exists] = await getDb().select<{ id: string }>("SELECT id FROM items WHERE id = ? AND archived_at IS NULL", [p.notes_item_id]);
    if (exists) return p.notes_item_id;
  }
  const item = await createItem({ kind: "note", title: `Notas: ${p.title}`.slice(0, 300), content: p.outcome ? `> ${p.outcome.replace(/\n/g, "\n> ")}\n\n` : "" });
  await getDb().execute("UPDATE projects SET notes_item_id = ?, updated_at = ? WHERE id = ?", [item.id, nowIso(), id]);
  await linkEntities({ type: "project", id }, { type: "item", id: item.id });
  emitChange("projects");
  return item.id;
}

export const projectTasks = (id: string): Promise<Task[]> => tasksOfProject(id);

/** Projetos em andamento parados: sem nenhuma tarefa pendente que indique o próximo passo. */
export async function projectsWithoutNextAction(ref: string): Promise<Project[]> {
  return (await listProjects(ref)).filter((p) => p.status === "active" && !p.nextAction);
}
