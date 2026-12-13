/**
 * Repetição de tarefas: a próxima data de uma tarefa recorrente. Sem React e sem banco, para testar.
 *
 * A série não acumula atraso: concluir hoje uma tarefa diária vencida há uma semana cria a próxima
 * para amanhã, e não sete tarefas atrasadas.
 */
import { addDays, parseLocalDate, toLocalDate } from "./dates";

export const RECURRENCES = ["daily", "weekdays", "weekly", "monthly"] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  daily: "Todo dia",
  weekdays: "Dias úteis (seg. a sex.)",
  weekly: "Toda semana",
  monthly: "Todo mês",
};

const step = (date: string, rule: Recurrence, monthDay: number): string => {
  if (rule === "daily") return addDays(date, 1);
  if (rule === "weekly") return addDays(date, 7);
  if (rule === "weekdays") {
    let next = addDays(date, 1);
    while ([0, 6].includes(parseLocalDate(next).getDay())) next = addDays(next, 1);
    return next;
  }
  // Todo mês: mesmo dia; num mês mais curto, o último dia daquele mês.
  const d = parseLocalDate(date);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate();
  return toLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, Math.min(monthDay, lastDay), 12));
};

/** Primeira ocorrência depois de `due` e depois de `ref` (o dia em que a tarefa foi concluída). */
export function nextOccurrence(due: string, rule: Recurrence, ref: string): string {
  const monthDay = parseLocalDate(due).getDate();
  let next = step(due, rule, monthDay);
  while (next <= ref) next = step(next, rule, monthDay);
  return next;
}
