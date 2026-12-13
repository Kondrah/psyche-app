/**
 * Repositório de Documentos. Um documento é um `item` (kind = 'document'); quando vem de um
 * arquivo, tem um `attachment` (cópia em files/) e dados em `doc_files`. Renomear e mover são
 * operações do catálogo: o arquivo guardado mantém o mesmo caminho, então nada se quebra.
 */
import { getDb, SqlValue } from "../client";
import { emitChange } from "../../lib/events";
import { nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { DocumentImport } from "../../services/native";
import { createAttachment } from "./attachments";
import { createItem } from "./items";

const db = () => getDb();
const marks = (n: number) => Array(n).fill("?").join(",");
const changed = () => {
  emitChange("items");
  emitChange("documents");
};

/* ───────────── Pastas ───────────── */

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  position: number;
}

export async function listFolders(): Promise<Folder[]> {
  const rows = await db().select<{ id: string; name: string; parent_id: string | null; position: number }>(
    "SELECT id, name, parent_id, position FROM doc_folders ORDER BY position, name COLLATE NOCASE",
  );
  return rows.map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id, position: Number(r.position) }));
}

export async function createFolder(name: string, parentId: string | null = null): Promise<string> {
  const id = crypto.randomUUID();
  await db().execute(
    `INSERT INTO doc_folders (id, name, parent_id, position, created_at)
     VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM doc_folders WHERE parent_id IS ?), ?)`,
    [id, requireText(name, "Nome da pasta", 80), parentId, parentId, nowIso()],
  );
  changed();
  return id;
}

export async function renameFolder(id: string, name: string): Promise<void> {
  await db().execute("UPDATE doc_folders SET name = ? WHERE id = ?", [requireText(name, "Nome da pasta", 80), id]);
  changed();
}

/** Move a pasta para dentro de outra (ou para a raiz). Impede ciclos. */
export async function moveFolder(id: string, parentId: string | null): Promise<void> {
  if (parentId) {
    const all = await listFolders();
    for (let p: string | null = parentId; p; p = all.find((f) => f.id === p)?.parentId ?? null)
      if (p === id) throw new ValidationError("Uma pasta não pode ficar dentro dela mesma.");
  }
  await db().execute("UPDATE doc_folders SET parent_id = ? WHERE id = ?", [parentId, id]);
  changed();
}

/** Exclui a pasta e as subpastas. Os documentos não são apagados: ficam "Sem pasta". */
export async function deleteFolder(id: string): Promise<void> {
  await db().execute("DELETE FROM doc_folders WHERE id = ?", [id]);
  changed();
}

/* ───────────── Documentos ───────────── */

export type TextState = "pending" | "indexed" | "empty" | "unsupported" | "failed";

export interface DocEntry {
  id: string;
  title: string;
  icon: string | null;
  categoryId: string | null;
  favorite: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  openedAt: string | null;
  folderId: string | null;
  /** Documento interno (escrito no app) quando não há arquivo. */
  file: null | {
    attachmentId: string;
    storedPath: string;
    originalName: string;
    extension: string;
    size: number;
    importedAt: string;
    sha256: string | null;
    sourceModifiedAt: string | null;
    textStatus: TextState;
    textChars: number;
    missing: boolean;
    checkedAt: string | null;
  };
}

interface DocRow {
  id: string;
  title: string;
  icon: string | null;
  category_id: string | null;
  favorite: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  opened_at: string | null;
  folder_id: string | null;
  attachment_id: string | null;
  stored_path: string | null;
  original_name: string | null;
  extension: string | null;
  size: number | null;
  att_created: string | null;
  sha256: string | null;
  source_modified_at: string | null;
  text_status: TextState | null;
  text_chars: number | null;
  missing: number | null;
  checked_at: string | null;
}

const toDoc = (r: DocRow): DocEntry => ({
  id: r.id,
  title: r.title,
  icon: r.icon,
  categoryId: r.category_id,
  favorite: Number(r.favorite) === 1,
  archived: !!r.archived_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  openedAt: r.opened_at,
  folderId: r.folder_id,
  file: r.attachment_id
    ? {
        attachmentId: r.attachment_id,
        storedPath: r.stored_path!,
        originalName: r.original_name!,
        extension: (r.extension ?? "").toLowerCase(),
        size: Number(r.size ?? 0),
        importedAt: r.att_created!,
        sha256: r.sha256,
        sourceModifiedAt: r.source_modified_at,
        textStatus: r.text_status ?? "pending",
        textChars: Number(r.text_chars ?? 0),
        missing: Number(r.missing ?? 0) === 1,
        checkedAt: r.checked_at,
      }
    : null,
});

const DOC_SELECT = `SELECT i.id, i.title, i.icon, i.category_id, i.favorite, i.archived_at, i.created_at, i.updated_at, i.opened_at,
    m.folder_id, a.id AS attachment_id, a.stored_path, a.original_name, a.extension, a.size, a.created_at AS att_created,
    f.sha256, f.source_modified_at, f.text_status, f.text_chars, f.missing, f.checked_at
  FROM items i
  LEFT JOIN doc_meta m ON m.item_id = i.id
  LEFT JOIN attachments a ON a.id = i.attachment_id
  LEFT JOIN doc_files f ON f.attachment_id = a.id`;

export interface DocFilter {
  folderId?: string | "none";
  /** Inclui documentos das subpastas da pasta escolhida. */
  folderIds?: string[];
  view?: "all" | "recent" | "favorites" | "archived" | "missing";
  extensions?: string[];
  internalOnly?: boolean;
  tagId?: string;
  categoryId?: string;
  text?: string;
  order?: "name" | "modified" | "imported" | "opened" | "size" | "type";
}

export async function listDocuments(f: DocFilter = {}): Promise<DocEntry[]> {
  const where = ["i.kind = 'document'"];
  const p: SqlValue[] = [];
  where.push(f.view === "archived" ? "i.archived_at IS NOT NULL" : "i.archived_at IS NULL");
  if (f.view === "favorites") where.push("i.favorite = 1");
  if (f.view === "recent") where.push("i.opened_at IS NOT NULL");
  if (f.view === "missing") where.push("f.missing = 1");
  if (f.folderId === "none") where.push("m.folder_id IS NULL");
  else if (f.folderIds?.length) (where.push(`m.folder_id IN (${marks(f.folderIds.length)})`), p.push(...f.folderIds));
  else if (f.folderId) (where.push("m.folder_id = ?"), p.push(f.folderId));
  if (f.internalOnly) where.push("i.attachment_id IS NULL");
  else if (f.extensions?.length) (where.push(`LOWER(a.extension) IN (${marks(f.extensions.length)})`), p.push(...f.extensions));
  if (f.categoryId) (where.push("i.category_id = ?"), p.push(f.categoryId));
  if (f.tagId) (where.push("EXISTS (SELECT 1 FROM entity_tags et WHERE et.entity_type = 'item' AND et.entity_id = i.id AND et.tag_id = ?)"), p.push(f.tagId));
  if (f.text?.trim()) {
    const like = `%${f.text.trim().replace(/[%_]/g, "")}%`;
    where.push("(i.title LIKE ? OR a.original_name LIKE ? OR i.content LIKE ? OR EXISTS (SELECT 1 FROM doc_text t WHERE t.item_id = i.id AND t.text LIKE ?))");
    p.push(like, like, like, like);
  }
  const order = {
    name: "i.title COLLATE NOCASE ASC",
    modified: "i.updated_at DESC",
    imported: "i.created_at DESC",
    opened: "COALESCE(i.opened_at, '') DESC",
    size: "COALESCE(a.size, 0) DESC",
    type: "COALESCE(LOWER(a.extension), '') ASC, i.title COLLATE NOCASE",
  }[f.order ?? (f.view === "recent" ? "opened" : "modified")];
  const rows = await db().select<DocRow>(`${DOC_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 2000`, p);
  return rows.map(toDoc);
}

export async function getDocument(id: string): Promise<DocEntry | null> {
  const rows = await db().select<DocRow>(`${DOC_SELECT} WHERE i.id = ?`, [id]);
  return rows[0] ? toDoc(rows[0]) : null;
}

export async function countByFolder(): Promise<Map<string | null, number>> {
  const rows = await db().select<{ folder_id: string | null; n: number }>(
    "SELECT m.folder_id, COUNT(*) AS n FROM items i LEFT JOIN doc_meta m ON m.item_id = i.id WHERE i.kind = 'document' AND i.archived_at IS NULL GROUP BY m.folder_id",
  );
  return new Map(rows.map((r) => [r.folder_id, Number(r.n)]));
}

export interface DuplicateHit {
  itemId: string;
  title: string;
  reason: "conteúdo idêntico" | "mesmo nome e tamanho";
}

/** Duplicatas de um arquivo prestes a ser registrado: mesmo SHA-256, ou mesmo nome e tamanho. */
export async function findDuplicates(file: { sha256: string; originalName: string; size: number }, ignoreAttachment?: string): Promise<DuplicateHit[]> {
  const rows = await db().select<{ id: string; title: string; sha256: string | null; original_name: string; size: number }>(
    `SELECT i.id, i.title, f.sha256, a.original_name, a.size FROM items i
     JOIN attachments a ON a.id = i.attachment_id LEFT JOIN doc_files f ON f.attachment_id = a.id
     WHERE i.kind = 'document' AND a.id IS NOT ? AND (f.sha256 = ? OR (a.original_name = ? AND a.size = ?))`,
    [ignoreAttachment ?? null, file.sha256, file.originalName, file.size],
  );
  return rows.map((r) => ({ itemId: r.id, title: r.title || r.original_name, reason: r.sha256 === file.sha256 ? "conteúdo idêntico" : "mesmo nome e tamanho" }));
}

export interface RegisterInput {
  title: string;
  folderId: string | null;
  categoryId: string | null;
}

/** Registra um arquivo já copiado pelo Rust: anexo, metadados, item e pasta. */
export async function registerDocument(file: DocumentImport, input: RegisterInput): Promise<string> {
  const att = await createAttachment({ originalName: file.originalName, storedPath: file.storedPath, extension: file.extension, size: file.size });
  await db().execute(
    "INSERT INTO doc_files (attachment_id, sha256, source_modified_at, text_status, checked_at) VALUES (?, ?, ?, 'pending', ?)",
    [att.id, file.sha256, file.modifiedMs ? new Date(file.modifiedMs).toISOString() : null, nowIso()],
  );
  const item = await createItem({
    kind: "document",
    title: input.title.trim() || file.originalName.replace(/\.[^.]+$/, ""),
    attachmentId: att.id,
    categoryId: input.categoryId,
  });
  if (input.folderId) await setFolder([item.id], input.folderId);
  changed();
  return item.id;
}

export async function setFolder(itemIds: string[], folderId: string | null): Promise<void> {
  for (const id of itemIds)
    await db().execute("INSERT INTO doc_meta (item_id, folder_id) VALUES (?, ?) ON CONFLICT (item_id) DO UPDATE SET folder_id = excluded.folder_id", [id, folderId]);
  changed();
}

/**
 * Renomeia o documento no catálogo: o título e o nome exibido do arquivo (mantendo a extensão).
 * O arquivo guardado não muda de caminho, então relações e links continuam válidos.
 */
export async function renameDocument(id: string, title: string): Promise<void> {
  const t = requireText(title, "Nome", 300);
  const doc = await getDocument(id);
  if (!doc) throw new ValidationError("Documento não encontrado.");
  await db().execute("UPDATE items SET title = ?, updated_at = ? WHERE id = ?", [t, nowIso(), id]);
  if (doc.file) {
    const ext = doc.file.extension ? `.${doc.file.extension}` : "";
    const base = t.replace(/[\\/:*?"<>|]/g, "-");
    await db().execute("UPDATE attachments SET original_name = ? WHERE id = ?", [base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`, doc.file.attachmentId]);
  }
  changed();
}

export async function saveExtraction(itemId: string, attachmentId: string, status: Exclude<TextState, "pending">, text: string): Promise<void> {
  if (status === "indexed")
    await db().execute("INSERT INTO doc_text (item_id, text) VALUES (?, ?) ON CONFLICT (item_id) DO UPDATE SET text = excluded.text", [itemId, optionalText(text, 2_000_000)]);
  else await db().execute("DELETE FROM doc_text WHERE item_id = ?", [itemId]);
  await db().execute(
    `INSERT INTO doc_files (attachment_id, text_status, text_chars) VALUES (?, ?, ?)
     ON CONFLICT (attachment_id) DO UPDATE SET text_status = excluded.text_status, text_chars = excluded.text_chars`,
    [attachmentId, status, status === "indexed" ? text.length : 0],
  );
  changed();
}

export async function getExtractedText(itemId: string): Promise<string | null> {
  const rows = await db().select<{ text: string }>("SELECT text FROM doc_text WHERE item_id = ?", [itemId]);
  return rows[0]?.text ?? null;
}

export async function setFileHash(attachmentId: string, sha256: string): Promise<void> {
  await db().execute(
    "INSERT INTO doc_files (attachment_id, sha256) VALUES (?, ?) ON CONFLICT (attachment_id) DO UPDATE SET sha256 = excluded.sha256",
    [attachmentId, sha256],
  );
}

/** Grava o resultado da verificação de integridade (arquivo presente ou ausente). */
export async function recordIntegrity(results: { attachmentId: string; exists: boolean }[]): Promise<number> {
  const now = nowIso();
  let missing = 0;
  for (const r of results) {
    if (!r.exists) missing++;
    await db().execute(
      `INSERT INTO doc_files (attachment_id, missing, checked_at) VALUES (?, ?, ?)
       ON CONFLICT (attachment_id) DO UPDATE SET missing = excluded.missing, checked_at = excluded.checked_at`,
      [r.attachmentId, r.exists ? 0 : 1, now],
    );
  }
  changed();
  return missing;
}

/** Documentos importados antes desta versão ganham a linha de metadados (texto pendente). */
export async function backfillFileRows(): Promise<number> {
  const r = await db().execute(
    `INSERT OR IGNORE INTO doc_files (attachment_id, text_status)
     SELECT a.id, 'pending' FROM attachments a JOIN items i ON i.attachment_id = a.id WHERE i.kind = 'document'`,
  );
  if (r.rowsAffected) changed();
  return r.rowsAffected;
}
