import { getDb } from "../client";
import { newId, nowIso } from "../../lib/util";
import { Attachment } from "../../types/models";

interface Row {
  id: string;
  original_name: string;
  stored_path: string;
  extension: string;
  size: number;
  created_at: string;
}

const toAttachment = (r: Row): Attachment => ({
  id: r.id,
  originalName: r.original_name,
  storedPath: r.stored_path,
  extension: r.extension,
  size: Number(r.size),
  createdAt: r.created_at,
});

export async function createAttachment(a: Omit<Attachment, "id" | "createdAt">): Promise<Attachment> {
  const id = newId();
  const createdAt = nowIso();
  await getDb().execute(
    "INSERT INTO attachments (id, original_name, stored_path, extension, size, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [id, a.originalName, a.storedPath, a.extension, a.size, createdAt],
  );
  return { ...a, id, createdAt };
}

export async function getAttachment(id: string): Promise<Attachment | null> {
  const rows = await getDb().select<Row>("SELECT * FROM attachments WHERE id = ?", [id]);
  return rows[0] ? toAttachment(rows[0]) : null;
}
