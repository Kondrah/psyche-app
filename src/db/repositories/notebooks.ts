/**
 * Repositório das Anotações (caderno pessoal).
 *
 * - Caderno = `categories` (kind = 'note') + dados próprios em `nb_notebooks`.
 *   `null` representa as "folhas soltas": páginas que não estão em nenhum caderno.
 * - Página = `items` (kind = 'note') + ordem e marcador em `nb_pages`. Os gatilhos da migração v8
 *   garantem que toda anotação tenha sua linha em `nb_pages`, de onde quer que seja criada.
 * - O número da página é derivado da ordem das páginas ativas do caderno.
 * - Histórico: antes de uma edição, o estado anterior vira um snapshot em `item_versions`
 *   (no máximo um a cada VERSION_INTERVAL_MS, e só se o texto mudou desde o último).
 */
import { getDb, SqlValue } from "../client";
import { emitChange } from "../../lib/events";
import { newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { Item } from "../../types/models";
import { folioLabel } from "../../lib/roman";
import { wordCount } from "../../lib/text";
import { addDays, toLocalDate } from "../../lib/dates";
import { getSetting, setSetting } from "./settings";
import { createItem, getItem, ItemPatch, rowToItem, updateItem } from "./items";
import { syncLinkRelations } from "./relations";
import { cleanSnippet, HIGHLIGHT_END, HIGHLIGHT_START, toFtsQuery } from "./search";

const db = () => getDb();
const changed = () => {
  emitChange("items");
  emitChange("categories");
};

/** Intervalo mínimo entre snapshots automáticos da mesma página. */
export const VERSION_INTERVAL_MS = 10 * 60 * 1000;
/** Quantas versões cada página guarda (as mais antigas são descartadas). */
export const MAX_VERSIONS = 50;

/* ───────────── Cadernos ───────────── */

export interface Notebook {
  id: string;
  name: string;
  description: string;
  cover: string | null;
  position: number;
  archivedAt: string | null;
  pageCount: number;
  bookmarkCount: number;
  /** Páginas preliminares, numeradas em romanos (0 = nenhuma). */
  frontMatter: number;
  /** Última edição de uma página do caderno (ou da criação do caderno, se vazio). */
  lastEditedAt: string | null;
}

interface NotebookRow {
  id: string;
  name: string;
  position: number;
  description: string | null;
  cover: string | null;
  archived_at: string | null;
  page_count: number;
  bookmark_count: number;
  front_matter: number | null;
  last_edited_at: string | null;
}

const toNotebook = (r: NotebookRow): Notebook => ({
  id: r.id,
  name: r.name,
  description: r.description ?? "",
  cover: r.cover,
  position: Number(r.position),
  archivedAt: r.archived_at,
  pageCount: Number(r.page_count),
  bookmarkCount: Number(r.bookmark_count),
  frontMatter: Number(r.front_matter ?? 0),
  lastEditedAt: r.last_edited_at,
});

const NOTEBOOK_SELECT = `
  SELECT c.id, c.name, c.position, n.description, n.cover, n.archived_at, n.front_matter,
    (SELECT COUNT(*) FROM items i WHERE i.kind = 'note' AND i.category_id = c.id AND i.archived_at IS NULL) AS page_count,
    (SELECT COUNT(*) FROM items i JOIN nb_pages p ON p.item_id = i.id
      WHERE i.kind = 'note' AND i.category_id = c.id AND i.archived_at IS NULL AND p.bookmark IS NOT NULL) AS bookmark_count,
    COALESCE((SELECT MAX(i.updated_at) FROM items i WHERE i.kind = 'note' AND i.category_id = c.id), n.updated_at, c.created_at) AS last_edited_at
  FROM categories c LEFT JOIN nb_notebooks n ON n.category_id = c.id
  WHERE c.kind = 'note'`;

export async function listNotebooks(opts: { archived?: boolean } = {}): Promise<Notebook[]> {
  const rows = await db().select<NotebookRow>(
    `${NOTEBOOK_SELECT} AND ${opts.archived ? "n.archived_at IS NOT NULL" : "n.archived_at IS NULL"} ORDER BY c.position, c.name COLLATE NOCASE`,
  );
  return rows.map(toNotebook);
}

export async function getNotebook(id: string): Promise<Notebook | null> {
  const rows = await db().select<NotebookRow>(`${NOTEBOOK_SELECT} AND c.id = ?`, [id]);
  return rows[0] ? toNotebook(rows[0]) : null;
}

/** Resumo das folhas soltas (páginas sem caderno), exibidas como um caderno à parte. */
export async function loosePagesCount(): Promise<number> {
  const rows = await db().select<{ n: number }>("SELECT COUNT(*) AS n FROM items WHERE kind = 'note' AND category_id IS NULL AND archived_at IS NULL");
  return Number(rows[0]?.n ?? 0);
}

async function assertUniqueName(name: string, exceptId?: string) {
  const rows = await db().select<{ id: string }>("SELECT id FROM categories WHERE kind = 'note' AND name = ? COLLATE NOCASE", [name]);
  if (rows.some((r) => r.id !== exceptId)) throw new ValidationError(`Já existe um caderno chamado “${name}”.`);
}

export async function createNotebook(input: { name: string; description?: string; cover?: string | null }): Promise<string> {
  const name = requireText(input.name, "Nome do caderno", 80);
  await assertUniqueName(name);
  const id = newId();
  const now = nowIso();
  await db().transaction([
    {
      sql: `INSERT INTO categories (id, kind, name, position, created_at)
            VALUES (?, 'note', ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM categories WHERE kind = 'note'), ?)`,
      params: [id, name, now],
    },
    {
      sql: "INSERT INTO nb_notebooks (category_id, description, cover, updated_at) VALUES (?, ?, ?, ?)",
      params: [id, optionalText(input.description, 2000).trim(), input.cover ?? null, now],
    },
  ]);
  changed();
  return id;
}

/** Garante a linha de metadados (cadernos criados por outras telas podem não tê-la). */
async function ensureMeta(id: string) {
  await db().execute("INSERT OR IGNORE INTO nb_notebooks (category_id, updated_at) VALUES (?, ?)", [id, nowIso()]);
}

export async function updateNotebook(id: string, patch: { name?: string; description?: string; cover?: string | null; frontMatter?: number }): Promise<void> {
  if (patch.name !== undefined) {
    const name = requireText(patch.name, "Nome do caderno", 80);
    await assertUniqueName(name, id);
    await db().execute("UPDATE categories SET name = ? WHERE id = ? AND kind = 'note'", [name, id]);
  }
  await ensureMeta(id);
  const sets: string[] = ["updated_at = ?"];
  const params: SqlValue[] = [nowIso()];
  if (patch.description !== undefined) {
    sets.push("description = ?");
    params.push(optionalText(patch.description, 2000).trim());
  }
  if (patch.cover !== undefined) {
    sets.push("cover = ?");
    params.push(patch.cover);
  }
  if (patch.frontMatter !== undefined) {
    const n = Math.trunc(patch.frontMatter);
    if (!Number.isFinite(n) || n < 0 || n > 50) throw new Error("Páginas preliminares: de 0 a 50.");
    sets.push("front_matter = ?");
    params.push(n);
  }
  await db().execute(`UPDATE nb_notebooks SET ${sets.join(", ")} WHERE category_id = ?`, [...params, id]);
  changed();
}

export async function setNotebookArchived(id: string, archived: boolean): Promise<void> {
  await ensureMeta(id);
  await db().execute("UPDATE nb_notebooks SET archived_at = ? WHERE category_id = ?", [archived ? nowIso() : null, id]);
  changed();
}

/** Exclui o caderno. As páginas não são apagadas: viram folhas soltas (ON DELETE SET NULL). */
export async function deleteNotebook(id: string): Promise<void> {
  await db().execute("DELETE FROM categories WHERE id = ? AND kind = 'note'", [id]);
  changed();
}

export async function reorderNotebooks(ids: string[]): Promise<void> {
  if (!ids.length) return;
  // Uma única instrução: a ordem nunca fica pela metade.
  const cases = ids.map(() => "WHEN ? THEN ?").join(" ");
  await db().execute(`UPDATE categories SET position = CASE id ${cases} END WHERE kind = 'note' AND id IN (${ids.map(() => "?").join(",")})`, [
    ...ids.flatMap((id, i) => [id, i]),
    ...ids,
  ]);
  changed();
}

/* ───────────── Páginas ───────────── */

export interface NotePage extends Item {
  /** Ordem da página no caderno (1, 2, 3…); 0 para páginas arquivadas. */
  number: number;
  /** Número impresso: romano nas preliminares (i, ii…), depois arábico a partir de 1; "" se arquivada. */
  folio: string;
  position: number;
  /** null = sem marcador; '' = marcador sem rótulo. */
  bookmark: string | null;
}

type PageRow = Parameters<typeof rowToItem>[0] & { position: number | null; bookmark: string | null };

const toPage = (r: PageRow, number: number, frontMatter = 0): NotePage => ({
  ...rowToItem(r),
  number,
  folio: folioLabel(number, frontMatter),
  position: Number(r.position ?? 0),
  bookmark: r.bookmark,
});

const PAGE_ORDER = "COALESCE(p.position, 0), i.created_at, i.id";

/** Páginas de um caderno (null = folhas soltas), na ordem do caderno, já numeradas. */
export async function listPages(notebookId: string | null, opts: { archived?: boolean } = {}): Promise<NotePage[]> {
  const rows = await db().select<PageRow>(
    `SELECT i.*, p.position, p.bookmark FROM items i LEFT JOIN nb_pages p ON p.item_id = i.id
     WHERE i.kind = 'note' AND i.category_id IS ? AND ${opts.archived ? "i.archived_at IS NOT NULL" : "i.archived_at IS NULL"}
     ORDER BY ${opts.archived ? "i.archived_at DESC" : PAGE_ORDER}`,
    [notebookId],
  );
  const fm = notebookId
    ? Number((await db().select<{ f: number }>("SELECT front_matter AS f FROM nb_notebooks WHERE category_id = ?", [notebookId]))[0]?.f ?? 0)
    : 0;
  return rows.map((r, i) => toPage(r, opts.archived ? 0 : i + 1, fm));
}

/** Uma página com o seu número e as vizinhas (para folhear). */
export async function pageContext(id: string): Promise<{ page: NotePage; prev: NotePage | null; next: NotePage | null; total: number } | null> {
  const item = await getItem(id);
  if (!item || item.kind !== "note") return null;
  if (item.archivedAt) {
    const rows = await db().select<PageRow>("SELECT i.*, p.position, p.bookmark FROM items i LEFT JOIN nb_pages p ON p.item_id = i.id WHERE i.id = ?", [id]);
    return { page: toPage(rows[0], 0), prev: null, next: null, total: 0 };
  }
  const pages = await listPages(item.categoryId);
  const idx = pages.findIndex((p) => p.id === id);
  if (idx < 0) return null;
  return { page: pages[idx], prev: pages[idx - 1] ?? null, next: pages[idx + 1] ?? null, total: pages.length };
}

/** Cria uma página no fim do caderno ou logo depois de outra página (`after`). */
export async function createPage(notebookId: string | null, opts: { title?: string; content?: string; after?: string } = {}): Promise<Item> {
  const item = await createItem({ kind: "note", categoryId: notebookId, title: opts.title, content: opts.content });
  if (opts.after) {
    const pages = await listPages(notebookId);
    const idx = pages.findIndex((p) => p.id === opts.after);
    const next = pages[idx + 1];
    if (idx >= 0 && next && next.id !== item.id) {
      await db().execute("UPDATE nb_pages SET position = ? WHERE item_id = ?", [(pages[idx].position + next.position) / 2, item.id]);
      emitChange("items");
    }
  }
  return item;
}

/** Move uma página uma posição para cima ou para baixo, trocando de lugar com a vizinha. */
export async function movePage(id: string, direction: "up" | "down"): Promise<void> {
  const item = await getItem(id);
  if (!item || item.archivedAt) return;
  const pages = await listPages(item.categoryId);
  const idx = pages.findIndex((p) => p.id === id);
  const other = pages[direction === "up" ? idx - 1 : idx + 1];
  if (idx < 0 || !other) return;
  const a = pages[idx];
  // Posições iguais (dados antigos) seriam trocadas por si mesmas; nesse caso renumera tudo antes.
  if (a.position === other.position) {
    await renumber(pages.map((p) => p.id));
    return movePage(id, direction);
  }
  await db().execute("UPDATE nb_pages SET position = CASE item_id WHEN ? THEN ? WHEN ? THEN ? END WHERE item_id IN (?, ?)", [
    a.id,
    other.position,
    other.id,
    a.position,
    a.id,
    other.id,
  ]);
  emitChange("items");
}

/** Define a ordem completa das páginas de um caderno (ex.: depois de arrastar no índice). */
export async function renumber(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const cases = ids.map(() => "WHEN ? THEN ?").join(" ");
  await db().execute(`UPDATE nb_pages SET position = CASE item_id ${cases} END WHERE item_id IN (${ids.map(() => "?").join(",")})`, [
    ...ids.flatMap((id, i) => [id, i + 1]),
    ...ids,
  ]);
  emitChange("items");
}

/** Leva a página para outro caderno (vai para o fim dele; o gatilho cuida da posição). */
export async function movePageTo(id: string, notebookId: string | null): Promise<void> {
  await updateItem(id, { categoryId: notebookId });
}

export async function setBookmark(id: string, label: string | null): Promise<void> {
  const value = label === null ? null : label.trim().slice(0, 60);
  await db().execute("INSERT OR IGNORE INTO nb_pages (item_id, position) VALUES (?, 0)", [id]);
  await db().execute("UPDATE nb_pages SET bookmark = ? WHERE item_id = ?", [value, id]);
  emitChange("items");
}

export interface PageRefWithNotebook extends NotePage {
  notebookName: string | null;
}

async function pagesWhere(where: string, order: string): Promise<PageRefWithNotebook[]> {
  const rows = await db().select<PageRow & { notebook_name: string | null }>(
    `SELECT i.*, p.position, p.bookmark, c.name AS notebook_name
     FROM items i LEFT JOIN nb_pages p ON p.item_id = i.id LEFT JOIN categories c ON c.id = i.category_id
     LEFT JOIN nb_notebooks n ON n.category_id = i.category_id
     WHERE i.kind = 'note' AND i.archived_at IS NULL AND n.archived_at IS NULL AND ${where} ORDER BY ${order}`,
  );
  // O número é o da página no seu caderno: calcula a partir das listas de cada caderno.
  const numbers = new Map<string, NotePage>();
  for (const nb of new Set(rows.map((r) => r.category_id))) for (const p of await listPages(nb)) numbers.set(p.id, p);
  return rows.map((r) => {
    const n = numbers.get(r.id);
    return { ...toPage(r, n?.number ?? 0), folio: n?.folio ?? "", notebookName: r.notebook_name };
  });
}

/** Marcadores de todos os cadernos ativos (ou de um só), na ordem dos cadernos e das páginas. */
export async function listBookmarks(): Promise<PageRefWithNotebook[]> {
  return pagesWhere("p.bookmark IS NOT NULL", `COALESCE(c.position, 1e9), ${PAGE_ORDER}`);
}

export async function listFavoritePages(): Promise<PageRefWithNotebook[]> {
  return pagesWhere("i.favorite = 1", "i.updated_at DESC");
}

export async function listRecentPages(limit = 6): Promise<PageRefWithNotebook[]> {
  const n = Math.max(1, Math.floor(limit));
  return pagesWhere(`i.id IN (SELECT id FROM items WHERE kind = 'note' AND archived_at IS NULL ORDER BY updated_at DESC LIMIT ${n})`, "i.updated_at DESC");
}

/** Todas as páginas arquivadas, de qualquer caderno. */
export async function listArchivedPages(): Promise<PageRefWithNotebook[]> {
  const rows = await db().select<PageRow & { notebook_name: string | null }>(
    `SELECT i.*, p.position, p.bookmark, c.name AS notebook_name
     FROM items i LEFT JOIN nb_pages p ON p.item_id = i.id LEFT JOIN categories c ON c.id = i.category_id
     WHERE i.kind = 'note' AND i.archived_at IS NOT NULL ORDER BY i.archived_at DESC`,
  );
  return rows.map((r) => ({ ...toPage(r, 0), notebookName: r.notebook_name }));
}

/* ───────────── Busca no conteúdo ───────────── */

export interface PageHit {
  id: string;
  title: string;
  notebookId: string | null;
  notebookName: string | null;
  /** Trecho do texto (não do título) com HIGHLIGHT_START/HIGHLIGHT_END em volta dos termos. */
  snippet: string;
}

/**
 * Busca nas anotações pelo índice FTS5. `scope`: undefined = todos os cadernos; null = folhas
 * soltas; id = um caderno. Páginas arquivadas ficam de fora.
 */
export async function searchPages(text: string, scope?: string | null, limit = 50): Promise<PageHit[]> {
  const q = toFtsQuery(text);
  if (!q) return [];
  const params: SqlValue[] = [q];
  let scopeSql = "";
  if (scope !== undefined) {
    scopeSql = "AND i.category_id IS ?";
    params.push(scope);
  }
  params.push(limit);
  const rows = await db().select<{ id: string; title: string; category_id: string | null; notebook_name: string | null; snippet: string }>(
    `SELECT i.id, i.title, i.category_id, c.name AS notebook_name,
            snippet(search_index, 3, '${HIGHLIGHT_START}', '${HIGHLIGHT_END}', '…', 16) AS snippet
     FROM search_index s JOIN items i ON i.id = s.entity_id
     LEFT JOIN categories c ON c.id = i.category_id
     WHERE search_index MATCH ? AND s.entity_type = 'item' AND i.kind = 'note' AND i.archived_at IS NULL ${scopeSql}
     ORDER BY bm25(search_index, 0, 0, 10.0, 1.0, 4.0) LIMIT ?`,
    params,
  );
  return rows.map((r) => ({ id: r.id, title: r.title, notebookId: r.category_id, notebookName: r.notebook_name, snippet: cleanSnippet(r.snippet) }));
}

/* ───────────── Histórico de versões ───────────── */

export type VersionReason = "auto" | "manual" | "restore";

export interface VersionSummary {
  id: string;
  itemId: string;
  title: string;
  reason: VersionReason;
  createdAt: string;
  chars: number;
}

export interface Version extends VersionSummary {
  content: string;
}

async function lastVersion(itemId: string): Promise<Version | null> {
  const rows = await db().select<{ id: string; item_id: string; title: string; content: string; reason: VersionReason; created_at: string }>(
    "SELECT * FROM item_versions WHERE item_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    [itemId],
  );
  const r = rows[0];
  return r ? { id: r.id, itemId: r.item_id, title: r.title, content: r.content, reason: r.reason, createdAt: r.created_at, chars: r.content.length } : null;
}

async function insertVersion(item: Item, reason: VersionReason, at = nowIso()): Promise<void> {
  await db().execute("INSERT INTO item_versions (id, item_id, title, content, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
    newId(),
    item.id,
    item.title,
    item.content,
    reason,
    at,
  ]);
  // Mantém só as MAX_VERSIONS mais recentes, numa única instrução.
  await db().execute(
    `DELETE FROM item_versions WHERE item_id = ? AND id NOT IN (
       SELECT id FROM item_versions WHERE item_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ${MAX_VERSIONS})`,
    [item.id, item.id],
  );
}

const sameText = (a: { title: string; content: string }, b: { title: string; content: string }) => a.title === b.title && a.content === b.content;

/**
 * Guarda o estado atual da página antes de uma edição, se fizer sentido: a página tem texto,
 * o último snapshot (ou a criação da página) tem mais de VERSION_INTERVAL_MS e o texto mudou.
 * Retorna true se um snapshot foi criado.
 */
export async function snapshotBeforeEdit(itemId: string, now = Date.now()): Promise<boolean> {
  const item = await getItem(itemId);
  if (!item || (!item.title.trim() && !item.content.trim())) return false;
  const last = await lastVersion(itemId);
  // Sem snapshot anterior, o relógio conta a partir da criação: uma página recém-criada não gera
  // versões de rascunhos de poucos segundos.
  const since = new Date(last?.createdAt ?? item.createdAt).getTime();
  if (now - since < VERSION_INTERVAL_MS) return false;
  if (last && sameText(last, item)) return false;
  await insertVersion(item, "auto", new Date(now).toISOString());
  return true;
}

/** Salva edições de uma página do caderno, registrando o histórico antes de alterar o texto. */
export async function savePageEdits(itemId: string, patch: ItemPatch, now = new Date()): Promise<void> {
  if (patch.content !== undefined || patch.title !== undefined) await snapshotBeforeEdit(itemId);
  if (patch.content !== undefined) {
    const before = (await getItem(itemId))?.content ?? "";
    const added = wordCount(patch.content) - wordCount(before);
    if (added > 0)
      await db().execute("INSERT INTO writing_log (date, words) VALUES (?, ?) ON CONFLICT (date) DO UPDATE SET words = words + excluded.words", [
        toLocalDate(now),
        added,
      ]);
  }
  await updateItem(itemId, patch);
  if (patch.content !== undefined) await syncLinkRelations(itemId, patch.content);
}

/** "Guardar versão agora": snapshot manual, independentemente do intervalo. */
export async function saveVersionNow(itemId: string): Promise<boolean> {
  const item = await getItem(itemId);
  if (!item) return false;
  const last = await lastVersion(itemId);
  if (last && sameText(last, item)) return false;
  await insertVersion(item, "manual");
  return true;
}

export async function listVersions(itemId: string): Promise<VersionSummary[]> {
  const rows = await db().select<{ id: string; item_id: string; title: string; reason: VersionReason; created_at: string; chars: number }>(
    "SELECT id, item_id, title, reason, created_at, length(content) AS chars FROM item_versions WHERE item_id = ? ORDER BY created_at DESC, rowid DESC",
    [itemId],
  );
  return rows.map((r) => ({ id: r.id, itemId: r.item_id, title: r.title, reason: r.reason, createdAt: r.created_at, chars: Number(r.chars) }));
}

export async function getVersion(id: string): Promise<Version | null> {
  const rows = await db().select<{ id: string; item_id: string; title: string; content: string; reason: VersionReason; created_at: string }>(
    "SELECT * FROM item_versions WHERE id = ?",
    [id],
  );
  const r = rows[0];
  return r ? { id: r.id, itemId: r.item_id, title: r.title, content: r.content, reason: r.reason, createdAt: r.created_at, chars: r.content.length } : null;
}

/**
 * Restaura uma versão. O estado atual é guardado antes (motivo "restore"), então restaurar
 * também pode ser desfeito pelo próprio histórico.
 */
export async function restoreVersion(versionId: string): Promise<Version> {
  const v = await getVersion(versionId);
  if (!v) throw new ValidationError("Versão não encontrada.");
  const item = await getItem(v.itemId);
  if (!item) throw new ValidationError("A página desta versão não existe mais.");
  if (!sameText(item, v)) await insertVersion(item, "restore");
  await updateItem(item.id, { title: v.title, content: v.content });
  await syncLinkRelations(item.id, v.content);
  return v;
}

export async function deleteVersion(id: string): Promise<void> {
  await db().execute("DELETE FROM item_versions WHERE id = ?", [id]);
  emitChange("items");
}

/* ───────────── Meta de palavras e sequência ───────────── */

export const getWordGoal = () => getSetting<number | null>("notes.wordGoal", null);
export async function setWordGoal(n: number | null): Promise<void> {
  if (n != null && (!Number.isInteger(n) || n < 1 || n > 100_000)) throw new ValidationError("Meta de palavras inválida.");
  await setSetting("notes.wordGoal", n);
}

/** Palavras novas hoje e a sequência de dias seguidos escrevendo (até hoje, ou até ontem se hoje ainda não). */
export async function writingStats(ref: string): Promise<{ today: number; streak: number }> {
  const rows = await db().select<{ date: string; words: number }>("SELECT date, words FROM writing_log WHERE date <= ? AND words > 0 ORDER BY date DESC LIMIT 400", [ref]);
  const days = new Set(rows.map((r) => r.date));
  const todayWords = Number(rows.find((r) => r.date === ref)?.words ?? 0);
  let d = days.has(ref) ? ref : addDays(ref, -1);
  let streak = 0;
  while (days.has(d)) {
    streak++;
    d = addDays(d, -1);
  }
  return { today: todayWords, streak };
}
