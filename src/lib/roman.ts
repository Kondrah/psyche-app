/** Algarismos romanos minúsculos (1–3999), como nas páginas preliminares de um livro. */
export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const table: [number, string][] = [
    [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"],
    [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
  ];
  let out = "";
  for (const [v, s] of table) while (n >= v) (out += s), (n -= v);
  return out;
}

/** Número impresso da página de ordem `n`: romano até `frontMatter`, depois arábico recomeçando em 1. */
export function folioLabel(n: number, frontMatter = 0): string {
  if (n <= 0) return "";
  return n <= frontMatter ? toRoman(n) : String(n - frontMatter);
}
