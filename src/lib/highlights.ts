/**
 * Destaques de leitura: lê o "My Clippings.txt" do Kindle (português e inglês) e, como alternativa,
 * um texto com um trecho por parágrafo. Sem React e sem banco, para testar.
 */

export interface Highlight {
  /** Obra, como aparece no arquivo (sem o autor entre parênteses). */
  work: string;
  author: string;
  text: string;
  /** "p. 12", "posição 123-125"… */
  locator: string;
}

const SEPARATOR = /^={6,}\s*$/m;

/** "Título (Autor)" → ["Título", "Autor"]. Aceita parênteses no título; o autor é o último grupo. */
function splitTitle(line: string): { work: string; author: string } {
  const clean = line.replace(/^﻿/, "").trim();
  const m = /^(.*)\(([^()]*)\)\s*$/.exec(clean);
  if (!m) return { work: clean, author: "" };
  return { work: m[1].trim() || clean, author: m[2].trim() };
}

/** Linha de metadados: só destaques entram (notas e marcadores do Kindle ficam de fora). */
function metaOf(line: string): { keep: boolean; locator: string } {
  const l = line.toLowerCase();
  if (/(marcador|bookmark)/.test(l)) return { keep: false, locator: "" };
  if (/(sua nota|your note|\bnota\b|\bnote\b)/.test(l) && !/(destaque|highlight)/.test(l)) return { keep: false, locator: "" };
  const page = /(?:p[aá]gina|page)\s+([\d\-–]+)/i.exec(line);
  const loc = /(?:posi[cç][aã]o|location|loc\.)\s+([\d\-–]+)/i.exec(line);
  return { keep: true, locator: page ? `p. ${page[1]}` : loc ? `posição ${loc[1]}` : "" };
}

/** Lê um "My Clippings.txt". Destaques repetidos (o Kindle grava de novo ao ajustar a seleção) saem. */
export function parseKindleClippings(input: string): Highlight[] {
  const out: Highlight[] = [];
  const seen = new Set<string>();
  for (const block of input.replace(/\r\n?/g, "\n").split(SEPARATOR)) {
    const lines = block.split("\n").map((l) => l.trim());
    while (lines.length && !lines[0]) lines.shift();
    if (lines.length < 3) continue;
    const { work, author } = splitTitle(lines[0]);
    const meta = metaOf(lines[1]);
    if (!meta.keep) continue;
    const text = lines.slice(2).join("\n").trim();
    if (!text) continue;
    const key = `${work}\u0000${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ work, author, text, locator: meta.locator });
  }
  // Um destaque ampliado depois inclui o anterior: fica só o mais longo.
  return out.filter((h) => !out.some((o) => o !== h && o.work === h.work && o.text.length > h.text.length && o.text.includes(h.text)));
}

/** Texto colado sem formato do Kindle: um trecho por parágrafo (linhas em branco separam). */
export function parsePlainHighlights(input: string, work: string, author = ""): Highlight[] {
  return input
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/^\s*[>"“”«»\-–•]+\s*/, "").replace(/["”»]\s*$/, "").trim())
    .filter((p) => p.length > 0)
    .map((text) => ({ work: work.trim(), author: author.trim(), text, locator: "" }));
}

/** Reconhece o formato pelo separador do Kindle. */
export const looksLikeKindle = (input: string): boolean => SEPARATOR.test(input) && /(destaque|highlight|posi[cç][aã]o|location)/i.test(input);

/** Agrupa por obra, para a revisão antes de gravar. */
export function groupByWork(list: Highlight[]): { work: string; author: string; items: Highlight[] }[] {
  const map = new Map<string, { work: string; author: string; items: Highlight[] }>();
  for (const h of list) {
    const k = h.work.toLowerCase();
    if (!map.has(k)) map.set(k, { work: h.work, author: h.author, items: [] });
    map.get(k)!.items.push(h);
  }
  return [...map.values()];
}
