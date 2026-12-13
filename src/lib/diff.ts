/**
 * Diferença linha a linha entre dois textos (para o histórico das anotações).
 *
 * Usa a maior subsequência comum (LCS) por programação dinâmica: O(n·m) em tempo e memória.
 * Anotações costumam ter poucas centenas de linhas; acima de MAX_CELLS o cálculo é trocado
 * por uma comparação simples (prefixo e sufixo comuns), que continua correta, só menos fina.
 */
export type DiffLine = { op: "same" | "add" | "del"; text: string };

const MAX_CELLS = 4_000_000;

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  // Prefixo e sufixo comuns saem do cálculo (caso mais comum: pequenas edições no meio).
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head = a.slice(0, start).map((text) => ({ op: "same" as const, text }));
  const tail = a.slice(endA).map((text) => ({ op: "same" as const, text }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  let mid: DiffLine[];
  if (midA.length * midB.length > MAX_CELLS) {
    mid = [...midA.map((text) => ({ op: "del" as const, text })), ...midB.map((text) => ({ op: "add" as const, text }))];
  } else {
    // lcs[i][j] = tamanho da LCS de midA[i:] e midB[j:]
    const n = midA.length;
    const m = midB.length;
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--) lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    mid = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        mid.push({ op: "same", text: midA[i] });
        i++;
        j++;
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) mid.push({ op: "del", text: midA[i++] });
      else mid.push({ op: "add", text: midB[j++] });
    }
    while (i < n) mid.push({ op: "del", text: midA[i++] });
    while (j < m) mid.push({ op: "add", text: midB[j++] });
  }
  return [...head, ...mid, ...tail];
}

/** Contagem de linhas adicionadas e removidas. */
export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.op === "add") added++;
    else if (l.op === "del") removed++;
  }
  return { added, removed };
}

