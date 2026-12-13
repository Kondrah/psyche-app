/** Texto corrido a partir de Markdown, para trechos em listas. */
export function excerpt(markdown: string, max = 220): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+(\[[ x]\]\s+)?/gim, "")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max).trimEnd()}…` : plain;
}

/** Divide uma captura rápida em título (primeira linha) e corpo (restante). */
export function splitCapture(text: string): { title: string; content: string } {
  const trimmed = text.trim();
  const nl = trimmed.indexOf("\n");
  if (nl === -1) return { title: trimmed.slice(0, 300), content: "" };
  return { title: trimmed.slice(0, nl).trim().slice(0, 300), content: trimmed.slice(nl + 1).trim() };
}

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = Math.round((now - new Date(iso).getTime()) / 1000);
  if (diff < 60) return "agora";
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 30) return `há ${Math.floor(diff / 86400)} d`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

/** Palavras de um texto Markdown (ignora a sintaxe mais comum). */
export function wordCount(markdown: string): number {
  const plain = markdown
    .replace(/\]\(#\/item\/[0-9a-f-]+\)/gi, "]")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/[#>*_`[\]~-]+/g, " ");
  const m = plain.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu);
  return m ? m.length : 0;
}

/** Sumário de uma página: os títulos (#, ##, ###) do Markdown, fora de blocos de código. */
export function outline(markdown: string): { level: 1 | 2 | 3; text: string }[] {
  const out: { level: 1 | 2 | 3; text: string }[] = [];
  let fence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ level: m[1].length as 1 | 2 | 3, text: m[2].replace(/[*_`]/g, "").trim() });
  }
  return out;
}

/** Um caderno inteiro em Markdown: folha de rosto, sumário e as páginas na ordem, com o fólio. */
export function notebookMarkdown(nb: { name: string; description: string }, pages: { title: string; content: string; folio: string }[]): string {
  const parts = [`# ${nb.name}`, ""];
  if (nb.description.trim()) parts.push(nb.description.trim(), "");
  if (pages.length) {
    parts.push("## Sumário", "", ...pages.map((p) => `- ${p.folio ? `p. ${p.folio} · ` : ""}${p.title.trim() || "Sem título"}`), "");
  }
  for (const p of pages) {
    parts.push("---", "", `## ${p.title.trim() || "Sem título"}`, "", ...(p.folio ? [`*p. ${p.folio}*`, ""] : []), p.content.trim(), "");
  }
  return parts.join("\n").trim() + "\n";
}
