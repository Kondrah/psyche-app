import { getDb } from "../client";
import { EntityRef, SearchResult } from "../../types/models";
import { refKey, summarize } from "./summaries";

/**
 * Converte o texto digitado numa consulta FTS5 segura: cada palavra vira um termo entre
 * aspas com busca por prefixo (`"filo"*`), todos obrigatórios. Aspas do usuário são
 * removidas para que nenhum caractere seja interpretado como operador.
 */
export function toFtsQuery(input: string): string | null {
  const terms = input
    .normalize("NFC")
    .replace(/["*^():]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (!terms.length) return null;
  return terms.map((t) => `"${t}"*`).join(" ");
}

const DERIVED = new Set(["doctext", "kmeta"]);

export const HIGHLIGHT_START = "\u0002";
export const HIGHLIGHT_END = "\u0003";

export async function searchAll(input: string, limit = 30): Promise<SearchResult[]> {
  const q = toFtsQuery(input);
  if (!q) return [];
  const rows = await getDb().select<{ entity_type: EntityRef["type"]; entity_id: string; snippet: string }>(
    `SELECT entity_type, entity_id,
            snippet(search_index, -1, '${HIGHLIGHT_START}', '${HIGHLIGHT_END}', '…', 14) AS snippet
     FROM search_index WHERE search_index MATCH ?
     ORDER BY bm25(search_index, 0, 0, 10.0, 1.0, 4.0) LIMIT ?`,
    [q, limit],
  );
  // Linhas auxiliares (texto extraído de arquivos, campos de registros do Conhecimento) apontam
  // para o próprio item.
  const refs = rows.map((r) => ({ type: DERIVED.has(r.entity_type as string) ? "item" : r.entity_type, id: r.entity_id }) as EntityRef);
  const summaries = await summarize(refs);
  const out: SearchResult[] = [];
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const key = refKey(refs[i]);
    const s = summaries.get(key);
    if (!s || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...s, snippet: cleanSnippet(r.snippet) });
  }
  return out;
}

/** Remove a sintaxe de links internos e Markdown mais comum do trecho exibido. */
export function cleanSnippet(s: string): string {
  return s
    .replace(/\]\(#\/item\/[0-9a-f-]+\)/gi, "]")
    .replace(/[#>*_`[\]]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
