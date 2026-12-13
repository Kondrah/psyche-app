import { getDb } from "../client";
import { EntityRef, EntitySummary, ItemKind } from "../../types/models";

/** Busca título/tipo de várias entidades heterogêneas de uma vez. */
export async function summarize(refs: EntityRef[]): Promise<Map<string, EntitySummary>> {
  const out = new Map<string, EntitySummary>();
  const ids = (type: EntityRef["type"]) => [...new Set(refs.filter((r) => r.type === type).map((r) => r.id))];
  const marks = (n: number) => Array(n).fill("?").join(",");
  const db = getDb();

  const itemIds = ids("item");
  if (itemIds.length) {
    const rows = await db.select<{ id: string; title: string; kind: ItemKind; icon: string | null; archived_at: string | null }>(
      `SELECT id, title, kind, icon, archived_at FROM items WHERE id IN (${marks(itemIds.length)})`,
      itemIds,
    );
    for (const r of rows)
      out.set(`item:${r.id}`, { ref: { type: "item", id: r.id }, title: r.title, kind: r.kind, icon: r.icon, archived: !!r.archived_at });
  }
  const taskIds = ids("task");
  if (taskIds.length) {
    const rows = await db.select<{ id: string; title: string; done_at: string | null }>(
      `SELECT id, title, done_at FROM tasks WHERE id IN (${marks(taskIds.length)})`,
      taskIds,
    );
    for (const r of rows)
      out.set(`task:${r.id}`, { ref: { type: "task", id: r.id }, title: r.title, kind: "task", icon: null, archived: !!r.done_at });
  }
  const deadlineIds = ids("deadline");
  if (deadlineIds.length) {
    const rows = await db.select<{ id: string; title: string; done_at: string | null }>(
      `SELECT id, title, done_at FROM deadlines WHERE id IN (${marks(deadlineIds.length)})`,
      deadlineIds,
    );
    for (const r of rows)
      out.set(`deadline:${r.id}`, { ref: { type: "deadline", id: r.id }, title: r.title, kind: "deadline", icon: null, archived: !!r.done_at });
  }
  const subjectIds = ids("subject");
  if (subjectIds.length) {
    const rows = await db.select<{ id: string; name: string; archived_at: string | null }>(
      `SELECT id, name, archived_at FROM study_subjects WHERE id IN (${marks(subjectIds.length)})`,
      subjectIds,
    );
    for (const r of rows)
      out.set(`subject:${r.id}`, { ref: { type: "subject", id: r.id }, title: r.name, kind: "subject", icon: null, archived: !!r.archived_at });
  }
  const txIds = ids("transaction");
  if (txIds.length) {
    const rows = await db.select<{ id: string; description: string; date: string; amount: number }>(
      `SELECT id, description, date, amount FROM fin_transactions WHERE id IN (${marks(txIds.length)})`,
      txIds,
    );
    for (const r of rows) {
      const value = (Number(r.amount) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const title = `${r.description || "Movimentação"} · ${value} · ${r.date.split("-").reverse().join("/")}`;
      out.set(`transaction:${r.id}`, { ref: { type: "transaction", id: r.id }, title, kind: "transaction", icon: null, archived: false });
    }
  }
  const projectIds = ids("project");
  if (projectIds.length) {
    const rows = await db.select<{ id: string; title: string; status: string }>(
      `SELECT id, title, status FROM projects WHERE id IN (${marks(projectIds.length)})`,
      projectIds,
    );
    for (const r of rows) out.set(`project:${r.id}`, { ref: { type: "project", id: r.id }, title: r.title, kind: "project", icon: null, archived: r.status === "done" });
  }
  return out;
}

export const refKey = (r: EntityRef): string => `${r.type}:${r.id}`;
