/**
 * Assinaturas: as recorrências de despesa (custo anual pela frequência) e, no histórico, cobranças
 * que se repetem — mesma descrição, valor parecido (±20%, cobre reajustes), em pelo menos 3 meses seguidos.
 * Tudo determinístico; a detecção é uma sugestão e a tela diz isso.
 */
import { addMonths } from "./finance";

export const annualCost = (amount: number, frequency: "weekly" | "monthly" | "yearly") =>
  frequency === "weekly" ? amount * 52 : frequency === "monthly" ? amount * 12 : amount;

export const normDesc = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\d+/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();

export interface Detected {
  description: string;
  /** Valor da última cobrança (centavos). */
  amount: number;
  months: string[];
  annual: number;
}

export function detectSubscriptions(txs: { description: string; amount: number; refMonth: string }[], exclude: string[] = []): Detected[] {
  const skip = new Set(exclude.map(normDesc));
  const groups = new Map<string, { description: string; amount: number; refMonth: string }[]>();
  for (const t of txs) {
    const k = normDesc(t.description);
    if (!k || skip.has(k)) continue;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: Detected[] = [];
  for (const list of groups.values()) {
    const byMonth = new Map<string, number>();
    for (const t of list) byMonth.set(t.refMonth, t.amount); // uma cobrança por mês (a última)
    const months = [...byMonth.keys()].sort();
    // maior sequência de meses consecutivos com valor parecido
    let best: string[] = [];
    let run: string[] = [];
    for (const m of months) {
      const prev = run[run.length - 1];
      const similar = prev && Math.abs(byMonth.get(m)! - byMonth.get(prev)!) <= byMonth.get(prev)! * 0.2;
      run = prev && addMonths(prev, 1) === m && similar ? [...run, m] : [m];
      if (run.length >= best.length) best = run;
    }
    if (best.length >= 3) {
      const amount = byMonth.get(best[best.length - 1])!;
      out.push({ description: list[list.length - 1].description, amount, months: best, annual: amount * 12 });
    }
  }
  return out.sort((a, b) => b.annual - a.annual);
}
