/**
 * CSV no formato que o Excel em português abre direto: separador ";", BOM UTF-8 e quebras CRLF.
 * Células com ";", aspas ou quebras de linha vão entre aspas.
 */
export const csvCell = (v: string | number | null | undefined) => {
  const s = v == null ? "" : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toCsv = (rows: (string | number | null | undefined)[][]) => "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");

/** Linhas de uma tabela da tela (cabeçalho e corpo), pelo texto visível de cada célula. */
export function tableRows(table: HTMLTableElement): string[][] {
  return [...table.querySelectorAll("tr")]
    .map((tr) =>
      [...tr.querySelectorAll("th, td")].map((c) => {
        // Campos editáveis (ex.: limite do orçamento) valem pelo valor digitado.
        const field = c.querySelector<HTMLInputElement | HTMLSelectElement>("input, select");
        const text = field ? (field instanceof HTMLSelectElement ? field.selectedOptions[0]?.textContent : field.value) : c.textContent;
        return (text ?? "").replace(/\s+/g, " ").trim();
      }),
    )
    .filter((r) => r.some(Boolean));
}

export const fileSlug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "relatorio";
