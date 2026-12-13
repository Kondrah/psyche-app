/**
 * Extração local de texto de PDFs com pdf.js. Reconstrói as linhas visuais agrupando os
 * fragmentos de texto pela posição vertical. PDFs digitalizados (imagens) não têm texto, e
 * nesse caso o retorno vem vazio e a interface oferece a digitação manual. Não há OCR.
 */
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export async function extractPdfLines(bytes: Uint8Array, maxPages = 60): Promise<string[]> {
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const doc = await task.promise;
  const lines: string[] = [];
  try {
    for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const rows = new Map<number, { x: number; s: string }[]>();
      for (const it of content.items) {
        if (!("str" in it) || !it.str.trim()) continue;
        const y = Math.round(it.transform[5] / 2.5);
        const x = it.transform[4];
        const row = rows.get(y) ?? rows.get(y - 1) ?? rows.get(y + 1);
        if (row) row.push({ x, s: it.str });
        else rows.set(y, [{ x, s: it.str }]);
      }
      [...rows.entries()]
        .sort((a, b) => b[0] - a[0])
        .forEach(([, parts]) => lines.push(parts.sort((a, b) => a.x - b.x).map((q) => q.s).join(" ")));
    }
  } finally {
    await task.destroy();
  }
  return lines;
}
