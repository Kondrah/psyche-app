/** Escolha estável por dia: o mesmo trecho o dia inteiro, outro amanhã (hash da data). */
export function pickForDay<T>(list: T[], date: string): T | undefined {
  if (!list.length) return undefined;
  let h = 0;
  for (const ch of date) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

/** Texto comparável: sem marcas de Markdown, espaços colapsados, sem caixa. */
export const plainForMatch = (s: string) =>
  s
    .replace(/[*_`>#~]|\[\[|\]\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** O trecho está mesmo na página? (garante que o florilégio só guarda texto do próprio usuário) */
export const excerptIn = (excerpt: string, content: string) => {
  const e = plainForMatch(excerpt);
  return e.length > 0 && plainForMatch(content).includes(e);
};
