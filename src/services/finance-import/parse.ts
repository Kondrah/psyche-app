/**
 * Leitura local de extratos e faturas. Nada sai do computador: CSV, OFX e XLSX são decodificados
 * aqui; o texto de PDFs vem de `pdfText.ts` (pdf.js) e passa por `parseTextLines`.
 *
 * O resultado é sempre uma lista de linhas "brutas" (data, descrição, valor com sinal) que o
 * usuário revisa antes de qualquer gravação. A extração é heurística e pode falhar; por isso
 * linhas sem data ou valor reconhecível aparecem marcadas para correção, em vez de sumirem.
 */
import { unzipSync, strFromU8 } from "fflate";
import { isValidLocalDate } from "../../lib/dates";
import { parseMoney } from "../../lib/money";

export type ImportFormat = "csv" | "ofx" | "xlsx" | "pdf" | "txt";

export interface RawLine {
  date: string | null;
  description: string;
  /** Centavos com sinal, como aparecem no arquivo (negativo = saída, na maioria dos extratos). */
  amount: number | null;
  /** Identificador do banco (FITID do OFX), quando existir. */
  ref?: string;
  installment?: { no: number; total: number };
  raw: string;
}

export interface RawTable {
  headers: string[];
  rows: string[][];
}

export interface ColumnMap {
  date: number;
  description: number;
  amount: number | null;
  debit: number | null;
  credit: number | null;
}

export function detectFormat(fileName: string, bytes: Uint8Array): ImportFormat | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "pdf"; // %PDF
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return ext === "xlsx" ? "xlsx" : null; // ZIP
  const head = decodeText(bytes.slice(0, 2048)).toUpperCase();
  if (head.includes("OFXHEADER") || head.includes("<OFX>")) return "ofx";
  if (ext === "ofx" || ext === "qfx") return "ofx";
  if (ext === "csv") return "csv";
  if (ext === "txt") return "txt";
  return null;
}

/** UTF-8 quando válido; senão Windows-1252, a codificação de muitos bancos brasileiros. */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.replace(/^﻿/, "");
}

/* ───────────── Datas ───────────── */

const MONTHS: Record<string, number> = {
  jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8,
  set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Datas em formatos comuns de extratos: 31/12/2026, 31/12/26, 2026-12-31, 31-12-2026, 31.12.2026,
 * 12 NOV, 12/nov e 31/12 (sem ano). Sem ano, usa `refDate` como âncora: um mês posterior ao da
 * referência pertence ao ano anterior (fatura de janeiro com compras de dezembro).
 */
export function parseDate(input: string, refDate: string): string | null {
  const s = input.trim().toLowerCase();
  let y: number | null = null;
  let m: number | null = null;
  let d: number | null = null;
  let match: RegExpMatchArray | null;
  if ((match = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (y < 100) y += 2000;
  } else if ((match = s.match(/^(\d{1,2})[/.-](\d{1,2})\b/))) [d, m] = [Number(match[1]), Number(match[2])];
  else if ((match = s.match(/^(\d{1,2})[\s/.-]*([a-zç]{3})[a-zç]*\.?(?:[\s/.-]+(\d{2,4}))?/))) {
    d = Number(match[1]);
    m = MONTHS[match[2]] ?? null;
    if (match[3]) y = Number(match[3]) < 100 ? Number(match[3]) + 2000 : Number(match[3]);
  }
  if (!m || !d) return null;
  if (y == null) {
    const [ry, rm] = refDate.split("-").map(Number);
    y = m > rm ? ry - 1 : ry;
  }
  const out = `${y}-${pad(m)}-${pad(d)}`;
  return isValidLocalDate(out) ? out : null;
}

/** Número de série de data do Excel (dias desde 1899-12-30) para YYYY-MM-DD. */
export function excelSerialToDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/* ───────────── Parcelas ───────────── */

/** Detecta "PARC 02/10", "Parcela 2 de 10" ou "02/10" no fim da descrição. */
export function detectInstallment(description: string): { no: number; total: number } | undefined {
  const m =
    description.match(/parc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i) ?? description.match(/(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})\s*$/);
  if (!m) return undefined;
  const no = Number(m[1]);
  const total = Number(m[2]);
  return total >= 2 && total <= 72 && no >= 1 && no <= total ? { no, total } : undefined;
}

/* ───────────── CSV ───────────── */

export function parseCsv(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const sample = lines.slice(0, 15).join("\n");
  const delim = [";", ",", "\t", "|"]
    .map((d) => ({ d, n: sample.split(d).length }))
    .sort((a, b) => b.n - a.n)[0].d;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delim) {
      row.push(field.trim());
      field = "";
    } else if (c === "\n") {
      row.push(field.trim());
      if (row.some((f) => f)) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field.trim());
  if (row.some((f) => f)) rows.push(row);
  return rows;
}

const HEADER_HINTS = {
  date: /^(data|date|dt|dia)\b|data (da )?(compra|transa|lan[cç]|mov)/i,
  description: /descri|hist[oó]rico|lan[cç]amento|estabelecimento|title|memo|detalhe|transa[cç][aã]o|benefici|nome/i,
  amount: /^(valor|amount|quantia|montante|valor \(r\$\)|valor r\$)/i,
  debit: /d[eé]bito|sa[ií]da|debit/i,
  credit: /cr[eé]dito|entrada|credit/i,
};

/** Encontra a linha de cabeçalho (bancos costumam colocar dados da conta antes) e as colunas. */
export function toTable(rows: string[][]): RawTable {
  const score = (r: string[]) =>
    r.filter((c) => Object.values(HEADER_HINTS).some((re) => re.test(c))).length + (r.some((c) => HEADER_HINTS.date.test(c)) ? 1 : 0);
  let headerIdx = 0;
  let best = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const s = score(rows[i]);
    if (s > best) {
      best = s;
      headerIdx = i;
    }
  }
  if (best < 2) headerIdx = -1;
  const width = Math.max(...rows.map((r) => r.length), 0);
  const headers = headerIdx >= 0 ? rows[headerIdx].map((h, i) => h || `Coluna ${i + 1}`) : Array.from({ length: width }, (_, i) => `Coluna ${i + 1}`);
  while (headers.length < width) headers.push(`Coluna ${headers.length + 1}`);
  return { headers, rows: rows.slice(headerIdx + 1).filter((r) => r.length > 1) };
}

/** Sugestão automática do mapeamento de colunas; o usuário pode corrigir na tela. */
export function guessColumns(t: RawTable): ColumnMap {
  const find = (re: RegExp, exclude: number[] = []) => t.headers.findIndex((h, i) => !exclude.includes(i) && re.test(h));
  let date = find(HEADER_HINTS.date);
  let description = find(HEADER_HINTS.description, [date]);
  const amount = find(HEADER_HINTS.amount, [date, description]);
  const debit = find(HEADER_HINTS.debit, [date, description, amount]);
  const credit = find(HEADER_HINTS.credit, [date, description, amount, debit]);
  // Sem cabeçalho: deduz pelo conteúdo da primeira linha de dados.
  const sample = t.rows[0] ?? [];
  if (date < 0) date = sample.findIndex((c) => parseDate(c, "2000-12-31") != null || excelSerialToDate(Number(c)) != null);
  if (description < 0) description = sample.findIndex((c, i) => i !== date && /[a-zA-Z]{3}/.test(c) && parseMoney(c) == null);
  let amountCol = amount >= 0 ? amount : null;
  if (amountCol == null && debit < 0 && credit < 0) {
    const idx = sample.findIndex((c, i) => i !== date && i !== description && parseMoney(c) != null);
    amountCol = idx >= 0 ? idx : null;
  }
  return {
    date: Math.max(0, date),
    description: Math.max(0, description),
    amount: amountCol,
    debit: amountCol == null && debit >= 0 ? debit : null,
    credit: amountCol == null && credit >= 0 ? credit : null,
  };
}

export function tableToLines(t: RawTable, map: ColumnMap, refDate: string): RawLine[] {
  return t.rows.map((r) => {
    const rawDate = r[map.date] ?? "";
    const serial = /^\d+(\.\d+)?$/.test(rawDate) ? excelSerialToDate(Number(rawDate)) : null;
    const date = serial ?? parseDate(rawDate, refDate);
    let amount: number | null = null;
    if (map.amount != null) amount = parseMoney(r[map.amount]);
    else {
      const debit = map.debit != null ? parseMoney(r[map.debit]) : null;
      const credit = map.credit != null ? parseMoney(r[map.credit]) : null;
      if (debit) amount = -Math.abs(debit);
      else if (credit) amount = Math.abs(credit);
    }
    const description = (r[map.description] ?? "").replace(/\s+/g, " ").trim();
    return { date, description, amount, installment: detectInstallment(description), raw: r.join(" · ") };
  });
}

/* ───────────── OFX ───────────── */

export interface OfxResult {
  lines: RawLine[];
  isCreditCard: boolean;
}

export function parseOfx(text: string): OfxResult {
  const isCreditCard = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text);
  const lines: RawLine[] = [];
  for (const block of text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? []) {
    const tag = (name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"))?.[1]?.trim() ?? "";
    const dt = tag("DTPOSTED");
    const date = /^\d{8}/.test(dt) ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : null;
    const memo = tag("MEMO");
    const name = tag("NAME");
    const description = (memo && name && !memo.includes(name) ? `${name} ${memo}` : memo || name).replace(/\s+/g, " ");
    // OFX usa ponto decimal; alguns bancos brasileiros exportam com vírgula.
    const amount = parseMoney(tag("TRNAMT").replace(/^(-?\d+)\.(\d{1,2})$/, "$1,$2"));
    lines.push({
      date: date && isValidLocalDate(date) ? date : null,
      description,
      amount,
      ref: tag("FITID") || undefined,
      installment: detectInstallment(description),
      raw: block.replace(/\s+/g, " ").slice(0, 200),
    });
  }
  return { lines, isCreditCard };
}

/* ───────────── XLSX ───────────── */

const XML_ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (XML_ENT[e] ?? `&${e};`),
  );

const colIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Lê a primeira planilha de um XLSX como tabela de textos (sem fórmulas nem formatação). */
export function parseXlsx(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes, { filter: (f) => f.name.startsWith("xl/") && f.name.endsWith(".xml") });
  const shared: string[] = [];
  const ss = files["xl/sharedStrings.xml"];
  if (ss) {
    for (const si of strFromU8(ss).match(/<si>[\s\S]*?<\/si>/g) ?? []) {
      shared.push(unescapeXml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
    }
  }
  const sheetName = Object.keys(files)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new Error("A planilha não contém abas legíveis.");
  const xml = strFromU8(files[sheetName]);
  const rows: string[][] = [];
  for (const rowXml of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) ?? []) {
    const row: string[] = [];
    for (const c of rowXml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
      const ref = c.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = c.match(/\bt="(\w+)"/)?.[1];
      let value = "";
      if (type === "inlineStr") value = unescapeXml((c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? ""));
      else {
        const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
        value = type === "s" ? (shared[Number(v)] ?? "") : unescapeXml(v);
      }
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push("");
      row[idx] = value.trim();
    }
    if (row.some((v) => v)) rows.push(row);
  }
  return rows;
}

/* ───────────── Texto (PDF/TXT) ───────────── */

const DATE_START =
  /^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s*[/.-]?\s*(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?(?:\s+\d{4})?)\s+(.+)$/i;
const AMOUNT_END = /\s(-\s?)?(?:R\$\s?)?(-?\s?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2})(\s?-)?(\s?[DC])?\s*$/i;
const SKIP = /saldo (anterior|do dia|final|dispon)|^saldo\b|total (da fatura|de |geral)|pagamento m[ií]nimo|limite (total|dispon)|encargos|juros do rotativo/i;

/**
 * Converte linhas de texto (extraídas de PDF ou TXT) em lançamentos: data no início, valor no fim,
 * descrição no meio. Linhas de saldo e totais são ignoradas e contadas em `skipped`.
 */
export function parseTextLines(lines: string[], refDate: string): { lines: RawLine[]; skipped: number } {
  const out: RawLine[] = [];
  let skipped = 0;
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    const dm = line.match(DATE_START);
    if (!dm) continue;
    const date = parseDate(dm[1], refDate);
    if (!date) continue;
    const rest = ` ${dm[2]}`;
    const am = rest.match(AMOUNT_END);
    if (!am) continue;
    let description = rest.slice(0, am.index).trim();
    if (SKIP.test(description)) {
      skipped++;
      continue;
    }
    // Algumas faturas trazem a data original e a data de lançamento: remove a segunda.
    description = description.replace(/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+/, "");
    let amount = parseMoney(am[2].replace(/\s/g, ""));
    const negative = !!am[1] || !!am[3] || am[4]?.trim().toUpperCase() === "D";
    if (amount != null && negative && amount > 0) amount = -amount;
    out.push({ date, description, amount, installment: detectInstallment(description), raw: line });
  }
  return { lines: out, skipped };
}
