/**
 * Florilégio: os trechos que o próprio usuário marcou. Duas fontes: trechos guardados de páginas
 * (Anotações, Lectio) e as citações registradas no Conhecimento. Nunca texto de fora: um trecho
 * só é aceito se estiver no texto da página de origem.
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { excerptIn } from "../../lib/florilegium";
import { newId, nowIso, ValidationError } from "../../lib/util";
import { getItem } from "./items";
import { listRecords } from "./knowledge";

const db = () => getDb();

export interface Excerpt {
  /** "x:<id>" para trechos guardados, "q:<id>" para citações do Conhecimento. */
  key: string;
  text: string;
  sourceId: string | null;
  /** Origem legível: título da página, ou autor e obra da citação. */
  source: string;
  kind: "excerpt" | "quote";
  createdAt: string;
}

export async function addExcerpt(sourceId: string, text: string): Promise<string> {
  const t = text.trim();
  if (!t) throw new ValidationError("Selecione um trecho para guardar.");
  if (t.length > 4000) throw new ValidationError("Trecho longo demais (até 4000 caracteres).");
  const item = await getItem(sourceId);
  if (!item) throw new ValidationError("A página de origem não existe.");
  if (!excerptIn(t, item.content) && !excerptIn(t, item.title)) throw new ValidationError("O trecho não está no texto desta página.");
  const id = newId();
  await db().execute("INSERT INTO florilegium (id, text, source_id, source_title, created_at) VALUES (?, ?, ?, ?, ?)", [id, t, sourceId, item.title, nowIso()]);
  emitChange("items");
  return id;
}

export async function deleteExcerpt(id: string): Promise<void> {
  await db().execute("DELETE FROM florilegium WHERE id = ?", [id]);
  emitChange("items");
}

/** Todos os trechos, em ordem estável (mais antigos primeiro), para a escolha do dia não pular. */
export async function listFlorilegium(): Promise<Excerpt[]> {
  const rows = await db().select<{ id: string; text: string; source_id: string | null; source_title: string; created_at: string; title: string | null }>(
    "SELECT f.*, i.title FROM florilegium f LEFT JOIN items i ON i.id = f.source_id ORDER BY f.created_at, f.id",
  );
  const own: Excerpt[] = rows.map((r) => ({
    key: `x:${r.id}`,
    text: r.text,
    sourceId: r.source_id,
    source: r.title ?? r.source_title,
    kind: "excerpt",
    createdAt: r.created_at,
  }));
  const quotes: Excerpt[] = (await listRecords())
    .filter((r) => r.type === "quote" && (r.meta.fields.text || r.title))
    .map((r) => ({
      key: `q:${r.id}`,
      text: r.meta.fields.text || r.title,
      sourceId: r.id,
      source: [r.meta.fields.author, r.meta.fields.work].filter(Boolean).join(", ") || "das suas citações",
      kind: "quote",
      createdAt: r.createdAt,
    }));
  return [...own, ...quotes].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));
}
