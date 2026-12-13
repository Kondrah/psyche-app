/**
 * Repositório do Conhecimento. Registros são `items` (kind = 'knowledge') com o tipo em
 * `subtype` e campos próprios em `kn_meta`. Áreas são `categories` com árvore em `kn_area_tree`.
 */
import { getDb, SqlValue } from "../client";
import { emitChange } from "../../lib/events";
import { newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { RecordType, RECORD_TYPES } from "../../content/knowledge";
import { Item } from "../../types/models";
import { createItem, listItems, rowToItem } from "./items";
import { linkEntities } from "./relations";

const db = () => getDb();
const changed = () => {
  emitChange("knowledge");
  emitChange("items");
};

/* ───────────── Áreas ───────────── */

/** Grupo de áreas (ex.: Trivium). Tudo do usuário: nome, nota, ordem; pode ser apagado. */
export interface AreaGroup {
  id: string;
  name: string;
  note: string;
  position: number;
}

export interface Area {
  id: string;
  name: string;
  parentId: string | null;
  /** Grupo da área; `null` = Outras áreas. Subáreas seguem o grupo da área de cima. */
  group: string | null;
  position: number;
}

const areasChanged = () => {
  changed();
  emitChange("categories");
};

const marks = (ids: string[]) => ids.map(() => "?").join(",");

export async function listAreaGroups(): Promise<AreaGroup[]> {
  const rows = await db().select<AreaGroup>("SELECT id, name, note, position FROM kn_area_groups ORDER BY position, name COLLATE NOCASE");
  return rows.map((r) => ({ ...r, position: Number(r.position) }));
}

export async function createAreaGroup(name: string, note = ""): Promise<string> {
  const n = requireText(name, "Nome do grupo", 60);
  const id = newId();
  await db().execute(
    "INSERT INTO kn_area_groups (id, name, note, position, created_at) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM kn_area_groups), ?)",
    [id, n, note.trim().slice(0, 120), nowIso()],
  );
  areasChanged();
  return id;
}

export async function updateAreaGroup(id: string, patch: { name?: string; note?: string }): Promise<void> {
  if (patch.name !== undefined) await db().execute("UPDATE kn_area_groups SET name = ? WHERE id = ?", [requireText(patch.name, "Nome do grupo", 60), id]);
  if (patch.note !== undefined) await db().execute("UPDATE kn_area_groups SET note = ? WHERE id = ?", [patch.note.trim().slice(0, 120), id]);
  areasChanged();
}

/** Troca a posição com o vizinho de cima (-1) ou de baixo (+1), renumerando a lista. */
async function swapPosition(table: "kn_area_groups" | "categories", list: { id: string }[], id: string, dir: -1 | 1): Promise<void> {
  const i = list.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const order = list.map((x) => x.id);
  [order[i], order[j]] = [order[j], order[i]];
  await db().transaction(order.map((x, k) => ({ sql: `UPDATE ${table} SET position = ? WHERE id = ?`, params: [k, x] })));
  areasChanged();
}

export const moveAreaGroup = async (id: string, dir: -1 | 1) => swapPosition("kn_area_groups", await listAreaGroups(), id, dir);

/** As áreas indicadas e todas as subáreas delas. */
export const subtreeIds = (areas: Area[], roots: string[]): string[] => {
  const out = [...roots];
  for (let i = 0; i < out.length; i++) for (const a of areas) if (a.parentId === out[i]) out.push(a.id);
  return out;
};

/**
 * Apaga o grupo. Por padrão as áreas vão para "Outras áreas"; com `withAreas`, as áreas do grupo
 * (e subáreas) também são apagadas. Registros nunca são apagados: ficam sem área.
 */
export async function deleteAreaGroup(id: string, opts: { withAreas?: boolean } = {}): Promise<void> {
  if (opts.withAreas) {
    const areas = await listAreas();
    const ids = subtreeIds(areas, areas.filter((a) => !a.parentId && a.group === id).map((a) => a.id));
    if (ids.length) await db().execute(`DELETE FROM categories WHERE id IN (${marks(ids)})`, ids);
  } else await db().execute("UPDATE kn_area_tree SET grp = NULL WHERE grp = ?", [id]);
  await db().execute("DELETE FROM kn_area_groups WHERE id = ?", [id]);
  areasChanged();
}

export async function listAreas(): Promise<Area[]> {
  const rows = await db().select<{ id: string; name: string; position: number; parent_id: string | null; grp: string | null }>(
    `SELECT c.id, c.name, c.position, t.parent_id, t.grp FROM categories c LEFT JOIN kn_area_tree t ON t.category_id = c.id
     WHERE c.kind = 'knowledge' ORDER BY c.position, c.name COLLATE NOCASE`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id, group: r.grp, position: Number(r.position) }));
}

export async function createArea(name: string, group: string | null = null, parentId: string | null = null): Promise<string> {
  const n = requireText(name, "Nome da área", 80);
  const exists = await db().select("SELECT 1 FROM categories WHERE kind = 'knowledge' AND name = ? COLLATE NOCASE", [n]);
  if (exists.length) throw new ValidationError(`Já existe a área “${n}”.`);
  const id = newId();
  await db().execute(
    "INSERT INTO categories (id, kind, name, position, created_at) VALUES (?, 'knowledge', ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM categories WHERE kind = 'knowledge'), ?)",
    [id, n, nowIso()],
  );
  const grp = parentId ? ((await db().select<{ grp: string | null }>("SELECT grp FROM kn_area_tree WHERE category_id = ?", [parentId]))[0]?.grp ?? null) : group;
  await db().execute("INSERT INTO kn_area_tree (category_id, parent_id, grp) VALUES (?, ?, ?)", [id, parentId, grp]);
  areasChanged();
  return id;
}

/** Cria as áreas sugeridas escolhidas, ignorando as que já existem. */
export async function addSuggestedAreas(names: string[], group: string | null = null): Promise<number> {
  const existing = new Set((await listAreas()).map((a) => a.name.toLowerCase()));
  let n = 0;
  for (const name of names) {
    if (existing.has(name.toLowerCase())) continue;
    await createArea(name, group);
    existing.add(name.toLowerCase());
    n++;
  }
  return n;
}

export async function renameArea(id: string, name: string): Promise<void> {
  const n = requireText(name, "Nome da área", 80);
  const exists = await db().select("SELECT 1 FROM categories WHERE kind = 'knowledge' AND name = ? COLLATE NOCASE AND id <> ?", [n, id]);
  if (exists.length) throw new ValidationError(`Já existe a área “${n}”.`);
  await db().execute("UPDATE categories SET name = ? WHERE id = ?", [n, id]);
  areasChanged();
}

/** Põe a área (com as subáreas) dentro de outra, ou no primeiro nível com `null`. */
export async function moveArea(id: string, parentId: string | null): Promise<void> {
  const all = await listAreas();
  if (parentId)
    for (let p: string | null = parentId; p; p = all.find((a) => a.id === p)?.parentId ?? null)
      if (p === id) throw new ValidationError("Uma área não pode ficar dentro dela mesma.");
  const grp = (parentId ? all.find((a) => a.id === parentId)?.group : all.find((a) => a.id === id)?.group) ?? null;
  const ids = subtreeIds(all, [id]);
  await db().transaction([
    {
      sql: `INSERT INTO kn_area_tree (category_id, parent_id, grp) VALUES (?, ?, ?)
            ON CONFLICT (category_id) DO UPDATE SET parent_id = excluded.parent_id, grp = excluded.grp`,
      params: [id, parentId, grp],
    },
    { sql: `UPDATE kn_area_tree SET grp = ? WHERE category_id IN (${marks(ids)})`, params: [grp, ...ids] },
  ]);
  areasChanged();
}

/** Muda o grupo de uma área: ela vai para o primeiro nível do grupo, levando as subáreas. */
export async function setAreaGroup(id: string, group: string | null): Promise<void> {
  const ids = subtreeIds(await listAreas(), [id]);
  await db().transaction([
    {
      sql: `INSERT INTO kn_area_tree (category_id, parent_id, grp) VALUES (?, NULL, ?)
            ON CONFLICT (category_id) DO UPDATE SET parent_id = NULL, grp = excluded.grp`,
      params: [id, group],
    },
    { sql: `UPDATE kn_area_tree SET grp = ? WHERE category_id IN (${marks(ids)})`, params: [group, ...ids] },
  ]);
  areasChanged();
}

/** Sobe ou desce a área entre as irmãs (mesma área de cima e, no primeiro nível, mesmo grupo). */
export async function reorderArea(id: string, dir: -1 | 1): Promise<void> {
  const all = await listAreas();
  const a = all.find((x) => x.id === id);
  if (!a) return;
  const siblings = all.filter((x) => x.parentId === a.parentId && (a.parentId !== null || x.group === a.group));
  await swapPosition("categories", siblings, id, dir);
}

/**
 * Exclui a área. Os registros não são apagados: ficam sem área. Subáreas sobem um nível ou,
 * com `withSubareas`, são excluídas junto.
 */
export async function deleteArea(id: string, opts: { withSubareas?: boolean } = {}): Promise<void> {
  if (opts.withSubareas) {
    const ids = subtreeIds(await listAreas(), [id]);
    await db().execute(`DELETE FROM categories WHERE id IN (${marks(ids)})`, ids);
  } else {
    const parent = (await db().select<{ parent_id: string | null }>("SELECT parent_id FROM kn_area_tree WHERE category_id = ?", [id]))[0]?.parent_id ?? null;
    await db().execute("UPDATE kn_area_tree SET parent_id = ? WHERE parent_id = ?", [parent, id]);
    await db().execute("DELETE FROM categories WHERE id = ?", [id]);
  }
  areasChanged();
}

/* ───────────── Registros ───────────── */

export interface KnMeta {
  fields: Record<string, string>;
  reading: string;
  understanding: string;
  deepen: boolean;
  question: string;
}

export const EMPTY_META: KnMeta = { fields: {}, reading: "", understanding: "", deepen: false, question: "" };

export interface KnRecord extends Item {
  type: RecordType;
  meta: KnMeta;
}

interface MetaRow {
  item_id: string;
  fields: string;
  reading: string;
  understanding: string;
  deepen: number;
  question: string;
}

const parseMeta = (r: MetaRow | undefined): KnMeta => {
  if (!r) return { ...EMPTY_META };
  let fields: Record<string, string> = {};
  try {
    const f = JSON.parse(r.fields);
    if (f && typeof f === "object") fields = f;
  } catch {
    /* campos ilegíveis: começa vazio, sem perder o registro */
  }
  return { fields, reading: r.reading, understanding: r.understanding, deepen: Number(r.deepen) === 1, question: r.question };
};

const asType = (s: string | null): RecordType => (RECORD_TYPES.some((t) => t.key === s) ? (s as RecordType) : "note");

export async function getMeta(itemId: string): Promise<KnMeta> {
  const rows = await db().select<MetaRow>("SELECT * FROM kn_meta WHERE item_id = ?", [itemId]);
  return parseMeta(rows[0]);
}

const READING = ["", "to_read", "reading", "read", "paused", "abandoned"];
const UNDERSTANDING = ["", "unclear", "partial", "understood"];

export async function setMeta(itemId: string, patch: Partial<KnMeta>): Promise<void> {
  const cur = await getMeta(itemId);
  const next = { ...cur, ...patch, fields: patch.fields ? Object.fromEntries(Object.entries(patch.fields).filter(([, v]) => v?.trim())) : cur.fields };
  if (!READING.includes(next.reading)) throw new ValidationError("Estado de leitura inválido.");
  if (!UNDERSTANDING.includes(next.understanding)) throw new ValidationError("Grau de compreensão inválido.");
  if (!["", "open", "answered"].includes(next.question)) throw new ValidationError("Estado da pergunta inválido.");
  const json = JSON.stringify(Object.fromEntries(Object.entries(next.fields).map(([k, v]) => [k, optionalText(v, 20_000)])));
  await db().execute(
    `INSERT INTO kn_meta (item_id, fields, reading, understanding, deepen, question, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (item_id) DO UPDATE SET fields = excluded.fields, reading = excluded.reading, understanding = excluded.understanding,
       deepen = excluded.deepen, question = excluded.question, updated_at = excluded.updated_at`,
    [itemId, json, next.reading, next.understanding, next.deepen ? 1 : 0, next.question, nowIso()],
  );
  changed();
}

export async function createRecord(type: RecordType, input: { areaId?: string | null; title?: string } = {}): Promise<Item> {
  const item = await createItem({ kind: "knowledge", subtype: type, categoryId: input.areaId ?? null, title: input.title ?? "" });
  await setMeta(item.id, type === "question" ? { question: "open" } : type === "book" || type === "article" ? { reading: "to_read" } : {});
  return item;
}

export async function setRecordType(itemId: string, type: RecordType): Promise<void> {
  await db().execute("UPDATE items SET subtype = ?, updated_at = ? WHERE id = ?", [type, nowIso(), itemId]);
  if (type === "question" && !(await getMeta(itemId)).question) await setMeta(itemId, { question: "open" });
  changed();
}

/** Todos os registros ativos com seus campos (a biblioteca de uma pessoa cabe tranquilamente em memória). */
export async function listRecords(opts: { archived?: boolean } = {}): Promise<KnRecord[]> {
  const items = await listItems({ kind: "knowledge", archived: opts.archived, order: "updated" });
  if (!items.length) return [];
  const metas = await db().select<MetaRow>("SELECT m.* FROM kn_meta m JOIN items i ON i.id = m.item_id WHERE i.kind = 'knowledge'");
  const byId = new Map(metas.map((m) => [m.item_id, m]));
  return items.map((i) => ({ ...i, type: asType(i.subtype), meta: parseMeta(byId.get(i.id)) }));
}

/* ───────────── Coleções ───────────── */

export interface Collection {
  id: string;
  name: string;
  description: string;
  count: number;
}

export async function listCollections(): Promise<Collection[]> {
  const rows = await db().select<{ id: string; name: string; description: string; n: number }>(
    `SELECT c.id, c.name, c.description, (SELECT COUNT(*) FROM kn_collection_items x JOIN items i ON i.id = x.item_id WHERE x.collection_id = c.id AND i.archived_at IS NULL) AS n
     FROM kn_collections c ORDER BY c.position, c.name COLLATE NOCASE`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, description: r.description, count: Number(r.n) }));
}

export async function createCollection(name: string, description = ""): Promise<string> {
  const id = newId();
  await db().execute(
    "INSERT INTO kn_collections (id, name, description, position, created_at) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM kn_collections), ?)",
    [id, requireText(name, "Nome da coleção", 120), optionalText(description, 5000), nowIso()],
  );
  changed();
  return id;
}

export async function updateCollection(id: string, name: string, description: string): Promise<void> {
  await db().execute("UPDATE kn_collections SET name = ?, description = ? WHERE id = ?", [requireText(name, "Nome da coleção", 120), optionalText(description, 5000), id]);
  changed();
}

export async function deleteCollection(id: string): Promise<void> {
  await db().execute("DELETE FROM kn_collections WHERE id = ?", [id]);
  changed();
}

export async function addToCollection(collectionId: string, itemId: string): Promise<void> {
  await db().execute(
    `INSERT OR IGNORE INTO kn_collection_items (collection_id, item_id, position, added_at)
     VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM kn_collection_items WHERE collection_id = ?), ?)`,
    [collectionId, itemId, collectionId, nowIso()],
  );
  changed();
}

export async function removeFromCollection(collectionId: string, itemId: string): Promise<void> {
  await db().execute("DELETE FROM kn_collection_items WHERE collection_id = ? AND item_id = ?", [collectionId, itemId]);
  changed();
}

/** Itens de uma coleção (pode incluir anotações e documentos, além de registros do Conhecimento). */
export async function collectionItems(collectionId: string): Promise<Item[]> {
  const rows = await db().select<Parameters<typeof rowToItem>[0]>(
    `SELECT i.* FROM kn_collection_items x JOIN items i ON i.id = x.item_id WHERE x.collection_id = ? AND i.archived_at IS NULL ORDER BY x.position`,
    [collectionId],
  );
  return rows.map(rowToItem);
}

export async function collectionsOf(itemId: string): Promise<string[]> {
  const rows = await db().select<{ collection_id: string }>("SELECT collection_id FROM kn_collection_items WHERE item_id = ?", [itemId]);
  return rows.map((r) => r.collection_id);
}

/* ───────────── Grafo ───────────── */

export interface GraphData {
  nodes: { id: string; title: string; kind: string; type: string | null; areaId: string | null }[];
  edges: { a: string; b: string }[];
}

/**
 * Registros do Conhecimento e os itens ligados a eles (anotações, documentos) por relações
 * manuais ou links internos. Tarefas e prazos ficam de fora do grafo intelectual.
 */
export async function graphData(): Promise<GraphData> {
  const edgesRaw = await db().select<{ a: string; b: string }>(
    `SELECT DISTINCT r.a_id AS a, r.b_id AS b FROM relations r
     JOIN items ia ON ia.id = r.a_id JOIN items ib ON ib.id = r.b_id
     WHERE r.a_type = 'item' AND r.b_type = 'item' AND ia.archived_at IS NULL AND ib.archived_at IS NULL
       AND (ia.kind = 'knowledge' OR ib.kind = 'knowledge')`,
  );
  const extra = new Set(edgesRaw.flatMap((e) => [e.a, e.b]));
  const rows = await db().select<{ id: string; title: string; kind: string; subtype: string | null; category_id: string | null }>(
    `SELECT id, title, kind, subtype, category_id FROM items WHERE archived_at IS NULL AND (kind = 'knowledge' OR id IN (${[...extra].map(() => "?").join(",") || "''"}))`,
    [...extra] as SqlValue[],
  );
  const seen = new Set<string>();
  const edges = edgesRaw.filter((e) => {
    const k = [e.a, e.b].sort().join("|");
    if (e.a === e.b || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { nodes: rows.map((r) => ({ id: r.id, title: r.title, kind: r.kind, type: r.subtype, areaId: r.category_id })), edges };
}

/* ───────────── Importação de destaques de leitura ───────────── */

const normTitle = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/**
 * Grava destaques como citações do Conhecimento, ligadas à obra (um livro existente com o mesmo
 * título ou um novo, marcado como lido). As citações entram no Florilégio pelo caminho de sempre.
 * Uma citação com o mesmo texto já registrada para a mesma obra não é duplicada.
 */
export async function importHighlights(list: { work: string; author: string; text: string; locator: string }[]): Promise<{ books: number; quotes: number; skipped: number }> {
  const records = await listRecords();
  const books = new Map(records.filter((r) => r.type === "book").map((r) => [normTitle(r.title), r.id]));
  const existing = new Set(records.filter((r) => r.type === "quote").map((r) => `${normTitle(r.meta.fields.work ?? "")}\u0000${(r.meta.fields.text ?? r.title).trim()}`));
  let newBooks = 0;
  let quotes = 0;
  let skipped = 0;
  for (const h of list) {
    const work = h.work.trim() || "Sem título";
    const key = `${normTitle(work)}\u0000${h.text.trim()}`;
    if (existing.has(key)) {
      skipped++;
      continue;
    }
    let bookId = books.get(normTitle(work));
    if (!bookId) {
      const book = await createRecord("book", { title: work.slice(0, 300) });
      await setMeta(book.id, { reading: "read", fields: h.author ? { author: h.author } : {} });
      bookId = book.id;
      books.set(normTitle(work), bookId);
      newBooks++;
    }
    const title = h.text.length > 120 ? `${h.text.slice(0, 117).trimEnd()}…` : h.text;
    const quote = await createRecord("quote", { title });
    await setMeta(quote.id, { fields: { text: h.text, author: h.author, work, locator: h.locator } });
    await linkEntities({ type: "item", id: quote.id }, { type: "item", id: bookId });
    existing.add(key);
    quotes++;
  }
  changed();
  return { books: newBooks, quotes, skipped };
}
