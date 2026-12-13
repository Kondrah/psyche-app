import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { newId, nowIso, requireText } from "../../lib/util";
import { Category, ItemKind } from "../../types/models";

interface Row {
  id: string;
  kind: ItemKind;
  name: string;
  position: number;
}

const toCategory = (r: Row): Category => ({ id: r.id, kind: r.kind, name: r.name, position: Number(r.position) });

export async function listCategories(kind: ItemKind): Promise<Category[]> {
  const rows = await getDb().select<Row>("SELECT * FROM categories WHERE kind = ? ORDER BY position, name", [kind]);
  return rows.map(toCategory);
}

export async function createCategory(kind: ItemKind, name: string): Promise<Category> {
  const clean = requireText(name, "Nome da categoria", 80);
  const existing = await getDb().select<Row>("SELECT * FROM categories WHERE kind = ? AND name = ?", [kind, clean]);
  if (existing[0]) return toCategory(existing[0]);
  const pos = await getDb().select<{ p: number | null }>("SELECT MAX(position) AS p FROM categories WHERE kind = ?", [kind]);
  const id = newId();
  await getDb().execute("INSERT INTO categories (id, kind, name, position, created_at) VALUES (?, ?, ?, ?, ?)", [
    id,
    kind,
    clean,
    Number(pos[0]?.p ?? -1) + 1,
    nowIso(),
  ]);
  emitChange("categories");
  return { id, kind, name: clean, position: Number(pos[0]?.p ?? -1) + 1 };
}

export async function renameCategory(id: string, name: string): Promise<void> {
  await getDb().execute("UPDATE categories SET name = ? WHERE id = ?", [requireText(name, "Nome da categoria", 80), id]);
  emitChange("categories");
}

/** Itens da categoria não são apagados: ficam "sem categoria" (ON DELETE SET NULL). */
export async function deleteCategory(id: string): Promise<void> {
  await getDb().execute("DELETE FROM categories WHERE id = ?", [id]);
  emitChange("categories");
  emitChange("items");
}

export async function reorderCategories(ids: string[]): Promise<void> {
  await getDb().transaction(ids.map((id, i) => ({ sql: "UPDATE categories SET position = ? WHERE id = ?", params: [i, id] })));
  emitChange("categories");
}
