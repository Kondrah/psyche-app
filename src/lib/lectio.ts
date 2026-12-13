/**
 * Referências bíblicas para a concordância pessoal da lectio: "Lc 14,15-24" → livro "Lc",
 * capítulo 14. Aceita livros numerados ("1Cor 13", "1 Jo 4,8") e nomes por extenso curtos.
 */
export interface BibleRef {
  book: string;
  chapter: number;
  /** A referência como o usuário escreveu, normalizada nos espaços. */
  text: string;
}

const REF = /^\s*([1-3]\s?)?([A-Za-zÀ-ÿ]{1,12})\.?\s*(\d{1,3})(?:\s*[,:.]\s*[\d\-–,.\sab]+)?\s*$/;

export function parseBibleRef(input: string): BibleRef | null {
  const m = REF.exec(input.trim());
  if (!m) return null;
  const book = `${(m[1] ?? "").replace(/\s/g, "")}${m[2].charAt(0).toUpperCase()}${m[2].slice(1).toLowerCase()}`;
  return { book, chapter: Number(m[3]), text: input.trim().replace(/\s+/g, " ") };
}
