import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { newId, ValidationError } from "../../lib/util";
import { EntityRef, Tag } from "../../types/models";

export function normalizeTagName(name: string): string {
  const clean = name.trim().replace(/^#/, "").replace(/\s+/g, "-").slice(0, 50);
  if (!clean) throw new ValidationError("Nome de tag vazio.");
  return clean;
}

export async function listTags(): Promise<(Tag & { count: number })[]> {
  const rows = await getDb().select<{ id: string; name: string; count: number }>(
    `SELECT t.id, t.name, COUNT(et.tag_id) AS count FROM tags t
     LEFT JOIN entity_tags et ON et.tag_id = t.id GROUP BY t.id ORDER BY t.name COLLATE NOCASE`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, count: Number(r.count) }));
}

export async function ensureTag(name: string): Promise<Tag> {
  const clean = normalizeTagName(name);
  const found = await getDb().select<Tag>("SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE", [clean]);
  if (found[0]) return found[0];
  const tag = { id: newId(), name: clean };
  await getDb().execute("INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)", [tag.id, tag.name]);
  const again = await getDb().select<Tag>("SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE", [clean]);
  return again[0] ?? tag;
}

export async function tagsFor(ref: EntityRef): Promise<Tag[]> {
  return getDb().select<Tag>(
    `SELECT t.id, t.name FROM tags t JOIN entity_tags et ON et.tag_id = t.id
     WHERE et.entity_type = ? AND et.entity_id = ? ORDER BY t.name COLLATE NOCASE`,
    [ref.type, ref.id],
  );
}

export async function addTag(ref: EntityRef, name: string): Promise<Tag> {
  const tag = await ensureTag(name);
  await getDb().execute("INSERT OR IGNORE INTO entity_tags (entity_type, entity_id, tag_id) VALUES (?, ?, ?)", [
    ref.type,
    ref.id,
    tag.id,
  ]);
  emitChange("tags");
  return tag;
}

export async function removeTag(ref: EntityRef, tagId: string): Promise<void> {
  await getDb().execute("DELETE FROM entity_tags WHERE entity_type = ? AND entity_id = ? AND tag_id = ?", [ref.type, ref.id, tagId]);
  emitChange("tags");
}

export async function renameTag(id: string, name: string): Promise<void> {
  await getDb().execute("UPDATE tags SET name = ? WHERE id = ?", [normalizeTagName(name), id]);
  emitChange("tags");
}

export async function deleteTag(id: string): Promise<void> {
  await getDb().execute("DELETE FROM tags WHERE id = ?", [id]);
  emitChange("tags");
}

/** Mapa entidade → tags, para exibir tags em listas sem uma consulta por linha. */
export async function tagsForMany(type: EntityRef["type"], ids: string[]): Promise<Map<string, Tag[]>> {
  const map = new Map<string, Tag[]>();
  if (!ids.length) return map;
  const rows = await getDb().select<{ entity_id: string; id: string; name: string }>(
    `SELECT et.entity_id, t.id, t.name FROM entity_tags et JOIN tags t ON t.id = et.tag_id
     WHERE et.entity_type = ? AND et.entity_id IN (${ids.map(() => "?").join(",")}) ORDER BY t.name COLLATE NOCASE`,
    [type, ...ids],
  );
  for (const r of rows) {
    const list = map.get(r.entity_id) ?? [];
    list.push({ id: r.id, name: r.name });
    map.set(r.entity_id, list);
  }
  return map;
}
