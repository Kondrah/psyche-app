/**
 * Extração local de texto para busca e pré-visualização. Lê uma cópia em memória; o arquivo
 * guardado não é alterado. Formatos sem suporte retornam "unsupported", e nada é inventado.
 */
import { strFromU8, unzipSync } from "fflate";
import { decodeText, parseXlsx } from "../finance-import/parse";

export type TextStatus = "indexed" | "empty" | "unsupported" | "failed";

/** Limite do texto guardado por documento (o índice de busca não precisa do livro inteiro duas vezes). */
export const MAX_TEXT = 400_000;

export interface Extraction {
  status: TextStatus;
  text: string;
  error?: string;
}

const XML_ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (XML_ENT[e] ?? `&${e};`),
  );

/** DOCX: texto dos parágrafos de word/document.xml (sem formatação, tabelas viram linhas). */
export function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" });
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("Arquivo DOCX sem word/document.xml.");
  return unescapeXml(
    strFromU8(xml)
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const stripHtml = (s: string) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");

/** Extrai o texto de formatos que não dependem do navegador (testável no Node). */
export function extractSync(ext: string, bytes: Uint8Array): Extraction {
  const e = ext.toLowerCase();
  try {
    let text: string;
    if (e === "docx") text = docxText(bytes);
    else if (e === "xlsx") text = parseXlsx(bytes).map((r) => r.join("\t")).join("\n");
    else if (["txt", "md", "markdown", "csv", "tsv", "json", "xml", "yml", "yaml", "log", "ini"].includes(e)) text = decodeText(bytes);
    else if (e === "html" || e === "htm") text = unescapeXml(stripHtml(decodeText(bytes)));
    else return { status: "unsupported", text: "" };
    return finish(text);
  } catch (err) {
    return { status: "failed", text: "", error: err instanceof Error ? err.message : String(err) };
  }
}

function finish(text: string): Extraction {
  const clean = text.replace(/\u0000/g, "").replace(/[ \t]{2,}/g, " ").trim();
  if (!clean) return { status: "empty", text: "" };
  return { status: "indexed", text: clean.slice(0, MAX_TEXT) };
}

/** Versão completa, incluindo PDF (pdf.js, carregado só quando necessário). */
export async function extractText(ext: string, bytes: Uint8Array): Promise<Extraction> {
  if (ext.toLowerCase() !== "pdf") return extractSync(ext, bytes);
  try {
    const { extractPdfLines } = await import("../finance-import/pdfText");
    return finish((await extractPdfLines(bytes, 300)).join("\n"));
  } catch (err) {
    return { status: "failed", text: "", error: err instanceof Error ? err.message : String(err) };
  }
}
