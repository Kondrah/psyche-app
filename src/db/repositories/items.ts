import { getDb, SqlValue } from "../client";
import { emitChange } from "../../lib/events";
import { bool, newId, nowIso, optionalText, ValidationError } from "../../lib/util";
import { Item, ItemKind, ITEM_KINDS } from "../../types/models";

interface ItemRow {
  id: string;
  kind: ItemKind;
  title: string;
  icon: string | null;
  cover: string | null;
  cover_position: number;
  content: string;
  description: string;
  category_id: string | null;
  subtype: string | null;
  url: string | null;
  attachment_id: string | null;
  pinned: number;
  favorite: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export const rowToItem = (r: ItemRow): Item => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  icon: r.icon,
  cover: r.cover,
  coverPosition: Number(r.cover_position),
  content: r.content,
  description: r.description,
  categoryId: r.category_id,
  subtype: r.subtype,
  url: r.url,
  attachmentId: r.attachment_id,
  pinned: bool(r.pinned),
  favorite: bool(r.favorite),
  archivedAt: r.archived_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function assertKind(kind: string): asserts kind is ItemKind {
  if (!ITEM_KINDS.includes(kind as ItemKind)) throw new ValidationError(`Tipo de item desconhecido: ${kind}`);
}

export interface NewItem {
  kind: ItemKind;
  title?: string;
  content?: string;
  description?: string;
  icon?: string | null;
  categoryId?: string | null;
  subtype?: string | null;
  url?: string | null;
  attachmentId?: string | null;
}

/** Itens em branco criados nesta sessão: só estes podem ser descartados ao sair sem escrever. */
const freshBlank = new Set<string>();

export async function createItem(input: NewItem): Promise<Item> {
  assertKind(input.kind);
  const id = newId();
  const now = nowIso();
  await getDb().execute(
    `INSERT INTO items (id, kind, title, content, description, icon, category_id, subtype, url, attachment_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.kind,
      (input.title ?? "").trim().slice(0, 300),
      optionalText(input.content),
      optionalText(input.description, 5000),
      input.icon ?? null,
      input.categoryId ?? null,
      input.subtype ?? null,
      input.url ?? null,
      input.attachmentId ?? null,
      now,
      now,
    ],
  );
  emitChange("items");
  const item = await getItem(id);
  if (!item) throw new Error("Falha ao criar item.");
  if (!item.title && !item.content.trim() && !item.description && !item.url && !item.attachmentId) freshBlank.add(id);
  return item;
}

/**
 * "Nova página" cria o registro na hora, para o editor ter onde gravar. Se a pessoa sair sem escrever
 * nada, ele é descartado em vez de virar um "Sem título" para sempre. Só vale para o que foi criado
 * nesta sessão e continua totalmente vazio: nada que já existia é apagado por aqui.
 */
export async function discardIfUntouched(id: string): Promise<boolean> {
  if (!freshBlank.has(id)) return false;
  const [r] = await getDb().select<{ n: number }>(
    `SELECT COUNT(*) AS n FROM items i
     WHERE i.id = ? AND i.title = '' AND trim(i.content) = '' AND i.description = '' AND i.url IS NULL AND i.attachment_id IS NULL
       AND i.icon IS NULL AND i.cover IS NULL AND i.favorite = 0 AND i.pinned = 0
       AND NOT EXISTS (SELECT 1 FROM entity_tags t WHERE t.entity_type = 'item' AND t.entity_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM relations x WHERE (x.a_type = 'item' AND x.a_id = i.id) OR (x.b_type = 'item' AND x.b_id = i.id))
       AND NOT EXISTS (SELECT 1 FROM kn_meta m WHERE m.item_id = i.id AND (m.fields <> '{}' OR m.reading NOT IN ('', 'to_read') OR m.understanding <> '' OR m.deepen <> 0 OR m.question NOT IN ('', 'open')))
       AND NOT EXISTS (SELECT 1 FROM kn_collection_items c WHERE c.item_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM reading_books b WHERE b.item_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM nb_pages p WHERE p.item_id = i.id AND p.bookmark IS NOT NULL)`,
    [id],
  );
  freshBlank.delete(id);
  if (!Number(r?.n)) return false;
  await getDb().execute("DELETE FROM items WHERE id = ?", [id]);
  emitChange("items");
  return true;
}

export async function getItem(id: string): Promise<Item | null> {
  const rows = await getDb().select<ItemRow>("SELECT * FROM items WHERE id = ?", [id]);
  return rows[0] ? rowToItem(rows[0]) : null;
}

export interface ItemQuery {
  kind?: ItemKind;
  categoryId?: string | null;
  archived?: boolean;
  favorite?: boolean;
  tagId?: string;
  subtype?: string;
  order?: "updated" | "created" | "title" | "opened";
  limit?: number;
  /**
   * Para listas que só mostram título e um trecho: traz os primeiros 300 caracteres do texto em
   * vez da página inteira (uma página longa pode ter centenas de milhares de caracteres).
   */
  light?: boolean;
}

const LIGHT_COLUMNS = `i.id, i.kind, i.title, i.icon, i.cover, i.cover_position, substr(i.content, 1, 300) AS content, i.description,
  i.category_id, i.subtype, i.url, i.attachment_id, i.pinned, i.favorite, i.archived_at, i.created_at, i.updated_at`;

export async function listItems(q: ItemQuery = {}): Promise<Item[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.kind) {
    where.push("i.kind = ?");
    params.push(q.kind);
  }
  if (q.categoryId !== undefined) {
    if (q.categoryId === null) where.push("i.category_id IS NULL");
    else {
      where.push("i.category_id = ?");
      params.push(q.categoryId);
    }
  }
  where.push(q.archived ? "i.archived_at IS NOT NULL" : "i.archived_at IS NULL");
  if (q.favorite) where.push("i.favorite = 1");
  if (q.subtype) {
    where.push("i.subtype = ?");
    params.push(q.subtype);
  }
  if (q.tagId) {
    where.push("EXISTS (SELECT 1 FROM entity_tags et WHERE et.entity_type = 'item' AND et.entity_id = i.id AND et.tag_id = ?)");
    params.push(q.tagId);
  }
  const order = {
    updated: "i.pinned DESC, i.updated_at DESC",
    created: "i.pinned DESC, i.created_at DESC",
    title: "i.pinned DESC, i.title COLLATE NOCASE ASC",
    opened: "COALESCE(i.opened_at, i.updated_at) DESC",
  }[q.order ?? "updated"];
  const limit = q.limit ? ` LIMIT ${Math.max(1, Math.floor(q.limit))}` : "";
  const rows = await getDb().select<ItemRow>(
    `SELECT ${q.light ? LIGHT_COLUMNS : "i.*"} FROM items i WHERE ${where.join(" AND ")} ORDER BY ${order}${limit}`,
    params,
  );
  return rows.map(rowToItem);
}

export type ItemPatch = Partial<
  Pick<
    Item,
    | "title"
    | "content"
    | "description"
    | "icon"
    | "cover"
    | "coverPosition"
    | "categoryId"
    | "subtype"
    | "url"
    | "attachmentId"
    | "pinned"
    | "favorite"
  >
>;

const COLUMN: Record<keyof ItemPatch, string> = {
  title: "title",
  content: "content",
  description: "description",
  icon: "icon",
  cover: "cover",
  coverPosition: "cover_position",
  categoryId: "category_id",
  subtype: "subtype",
  url: "url",
  attachmentId: "attachment_id",
  pinned: "pinned",
  favorite: "favorite",
};

/** Campos que não representam edição do conteúdo e, portanto, não alteram `updated_at`. */
const SILENT: (keyof ItemPatch)[] = ["pinned", "favorite", "coverPosition"];

export async function updateItem(id: string, patch: ItemPatch): Promise<void> {
  const keys = Object.keys(patch).filter((k) => k in COLUMN) as (keyof ItemPatch)[];
  if (keys.length === 0) return;
  if (patch.title !== undefined && patch.title.length > 300) throw new ValidationError("Título muito longo.");
  if (patch.content !== undefined) optionalText(patch.content);
  const sets = keys.map((k) => `${COLUMN[k]} = ?`);
  const params: SqlValue[] = keys.map((k) => {
    const v = patch[k];
    if (typeof v === "boolean") return v ? 1 : 0;
    return (v ?? null) as SqlValue;
  });
  if (keys.some((k) => !SILENT.includes(k))) {
    sets.push("updated_at = ?");
    params.push(nowIso());
  }
  params.push(id);
  await getDb().execute(`UPDATE items SET ${sets.join(", ")} WHERE id = ?`, params);
  emitChange("items");
}

export async function markOpened(id: string): Promise<void> {
  await getDb().execute("UPDATE items SET opened_at = ? WHERE id = ?", [nowIso(), id]);
}

export async function setArchived(id: string, archived: boolean): Promise<void> {
  await getDb().execute("UPDATE items SET archived_at = ?, pinned = 0 WHERE id = ?", [archived ? nowIso() : null, id]);
  emitChange("items");
}

/** Converte o item para outra área preservando id, conteúdo, tags e relações. */
export async function convertItem(id: string, kind: ItemKind): Promise<void> {
  assertKind(kind);
  await getDb().execute("UPDATE items SET kind = ?, category_id = NULL, updated_at = ? WHERE id = ?", [kind, nowIso(), id]);
  emitChange("items");
}

/**
 * Exclui definitivamente. Tags, relações e índice de busca são limpos por gatilhos no
 * banco. Retorna o caminho do anexo (se houver) para que o chamador apague o arquivo.
 */
export async function deleteItem(id: string): Promise<string | null> {
  const rows = await getDb().select<{ stored_path: string | null; attachment_id: string | null }>(
    `SELECT a.stored_path, i.attachment_id FROM items i LEFT JOIN attachments a ON a.id = i.attachment_id WHERE i.id = ?`,
    [id],
  );
  await getDb().execute("DELETE FROM items WHERE id = ?", [id]);
  const attachmentId = rows[0]?.attachment_id;
  if (attachmentId) {
    const still = await getDb().select<{ n: number }>("SELECT COUNT(*) AS n FROM items WHERE attachment_id = ?", [attachmentId]);
    if (Number(still[0]?.n ?? 0) === 0) {
      await getDb().execute("DELETE FROM attachments WHERE id = ?", [attachmentId]);
      emitChange("items");
      return rows[0]?.stored_path ?? null;
    }
  }
  emitChange("items");
  return null;
}

export async function countByKind(): Promise<Record<ItemKind, number>> {
  const rows = await getDb().select<{ kind: ItemKind; n: number }>(
    "SELECT kind, COUNT(*) AS n FROM items WHERE archived_at IS NULL GROUP BY kind",
  );
  const out = Object.fromEntries(ITEM_KINDS.map((k) => [k, 0])) as Record<ItemKind, number>;
  for (const r of rows) out[r.kind] = Number(r.n);
  return out;
}

/** Títulos de todas as páginas ativas (para as menções não ligadas). */
export async function itemTitles(): Promise<{ id: string; title: string }[]> {
  return getDb().select<{ id: string; title: string }>("SELECT id, title FROM items WHERE archived_at IS NULL AND title <> ''");
}
