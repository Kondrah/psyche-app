/**
 * Menções não ligadas: títulos de outras páginas que aparecem no texto mas ainda não estão
 * relacionados. Puramente determinístico: palavra inteira, sem acentos nem caixa; títulos curtos
 * (menos de 4 letras) ficam de fora para não sugerir ruído.
 */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface Candidate {
  id: string;
  title: string;
}

export function unlinkedMentions(text: string, candidates: Candidate[], exclude: Set<string>, limit = 8): Candidate[] {
  // Links Markdown não contam como menção (já são links).
  const body = ` ${fold(text.replace(/\[[^\]]*\]\([^)]*\)/g, " "))} `;
  const seen = new Set<string>();
  return candidates
    .filter((c) => !exclude.has(c.id))
    .map((c) => ({ c, t: fold(c.title).trim().replace(/\s+/g, " ") }))
    .filter(({ t }) => t.replace(/[^a-z0-9]/g, "").length >= 4)
    .sort((a, b) => b.t.length - a.t.length)
    .filter(({ t }) => {
      if (seen.has(t)) return false;
      const words = t.split(" ").map(escape).join("\\s+");
      const hit = new RegExp(`(^|[^a-z0-9])${words}($|[^a-z0-9])`).test(body);
      if (hit) seen.add(t);
      return hit;
    })
    .slice(0, limit)
    .map(({ c }) => c);
}
