import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { newId, nowIso, ValidationError } from "../../lib/util";
import { EntityRef, EntitySummary } from "../../types/models";
import { refKey, summarize } from "./summaries";

/**
 * Relações são não direcionadas e polimórficas: ligam qualquer entidade (item, tarefa,
 * prazo) a qualquer outra numa única tabela. `source = 'link'` marca relações criadas
 * automaticamente a partir de links internos no texto; `manual`, as criadas pelo usuário.
 */
export interface RelatedEntity extends EntitySummary {
  relationId: string;
  source: "manual" | "link";
  /** `out` = este item aponta para o outro; `in` = o outro aponta para este (backlink). */
  direction: "out" | "in";
}

export async function linkEntities(a: EntityRef, b: EntityRef, source: "manual" | "link" = "manual"): Promise<void> {
  if (a.type === b.type && a.id === b.id) throw new ValidationError("Um item não pode ser relacionado a si mesmo.");
  if (source === "manual") {
    const existing = await getDb().select<{ id: string }>(
      `SELECT id FROM relations WHERE source = 'manual' AND
        ((a_type = ? AND a_id = ? AND b_type = ? AND b_id = ?) OR (a_type = ? AND a_id = ? AND b_type = ? AND b_id = ?))`,
      [a.type, a.id, b.type, b.id, b.type, b.id, a.type, a.id],
    );
    if (existing.length) return;
  }
  await getDb().execute(
    "INSERT OR IGNORE INTO relations (id, source, a_type, a_id, b_type, b_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [newId(), source, a.type, a.id, b.type, b.id, nowIso()],
  );
  emitChange("relations");
}

export async function unlink(relationId: string): Promise<void> {
  await getDb().execute("DELETE FROM relations WHERE id = ?", [relationId]);
  emitChange("relations");
}

export async function relatedTo(ref: EntityRef): Promise<RelatedEntity[]> {
  const rows = await getDb().select<{ id: string; source: "manual" | "link"; a_type: string; a_id: string; b_type: string; b_id: string }>(
    "SELECT * FROM relations WHERE (a_type = ? AND a_id = ?) OR (b_type = ? AND b_id = ?) ORDER BY created_at",
    [ref.type, ref.id, ref.type, ref.id],
  );
  const others = rows.map((r) => {
    const out = r.a_type === ref.type && r.a_id === ref.id;
    const other = (out ? { type: r.b_type, id: r.b_id } : { type: r.a_type, id: r.a_id }) as EntityRef;
    return { r, other, direction: (out ? "out" : "in") as "out" | "in" };
  });
  const summaries = await summarize(others.map((o) => o.other));
  const result: RelatedEntity[] = [];
  for (const o of others) {
    const s = summaries.get(refKey(o.other));
    if (s) result.push({ ...s, relationId: o.r.id, source: o.r.source, direction: o.direction });
  }
  return result;
}

const LINK_RE = /\(#\/item\/([0-9a-f-]{36})\)/gi;

/** Extrai ids de páginas internas referenciadas no Markdown (`[texto](#/item/<id>)`). */
export function extractInternalLinks(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(LINK_RE)].map((m) => m[1].toLowerCase()))];
}

/** Sincroniza as relações automáticas de um item com os links presentes no seu texto. */
export async function syncLinkRelations(itemId: string, markdown: string): Promise<void> {
  const targets = extractInternalLinks(markdown).filter((id) => id !== itemId);
  const current = await getDb().select<{ id: string; b_id: string }>(
    "SELECT id, b_id FROM relations WHERE source = 'link' AND a_type = 'item' AND a_id = ?",
    [itemId],
  );
  const currentIds = new Set(current.map((c) => c.b_id));
  let changed = false;
  for (const c of current) {
    if (!targets.includes(c.b_id)) {
      await getDb().execute("DELETE FROM relations WHERE id = ?", [c.id]);
      changed = true;
    }
  }
  for (const t of targets) {
    if (currentIds.has(t)) continue;
    const exists = await getDb().select<{ n: number }>("SELECT COUNT(*) AS n FROM items WHERE id = ?", [t]);
    if (!Number(exists[0]?.n)) continue;
    await getDb().execute(
      "INSERT OR IGNORE INTO relations (id, source, a_type, a_id, b_type, b_id, created_at) VALUES (?, 'link', 'item', ?, 'item', ?, ?)",
      [newId(), itemId, t, nowIso()],
    );
    changed = true;
  }
  if (changed) emitChange("relations");
}
