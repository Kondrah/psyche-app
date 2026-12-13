/** Contas do Calendário, sem React e sem banco, para testar. */
import { addDays, isValidLocalDate, parseLocalDate } from "./dates";
import { daysInMonth } from "./finance";

/** Dias da grade do mês: começa no domingo e vai até completar a última semana. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const lead = parseLocalDate(first).getDay();
  const weeks = Math.ceil((lead + daysInMonth(month)) / 7);
  const start = addDays(first, -lead);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** Repetições anuais de `date` em [from, to], nunca antes da primeira. 29/02 cai em 28/02 nos anos comuns. */
export function yearlyOccurrences(date: string, from: string, to: string): string[] {
  const out: string[] = [];
  const lower = from > date ? from : date;
  for (let y = Number(lower.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const same = `${String(y).padStart(4, "0")}${date.slice(4)}`;
    const d = isValidLocalDate(same) ? same : `${same.slice(0, 8)}28`;
    if (d >= lower && d <= to) out.push(d);
  }
  return out;
}
