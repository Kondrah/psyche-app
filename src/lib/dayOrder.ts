import type { AgendaEntry } from "../db/repositories/agenda";
import type { Deadline, Task } from "../types/models";

export type DayEntry =
  | { kind: "deadline"; time: string; d: Deadline }
  | { kind: "agenda"; time: string | null; e: AgendaEntry }
  | { kind: "task"; time: string | null; task: Task };

/**
 * Ordem do dia: tudo o que tem horário (prazos, agenda, tarefas) em ordem cronológica; depois,
 * sem horário, a agenda e as tarefas na ordem de sempre. Tarefas concluídas vão para o fim.
 */
export function dayOrder(deadlines: Deadline[], agenda: AgendaEntry[], tasks: Task[]): DayEntry[] {
  const open = tasks.filter((t) => !t.doneAt);
  const done = tasks.filter((t) => t.doneAt);
  const timed: DayEntry[] = [
    ...deadlines.map((d) => ({ kind: "deadline" as const, time: d.dueAt.slice(11, 16), d })),
    ...agenda.filter((e) => e.time).map((e) => ({ kind: "agenda" as const, time: e.time, e })),
    ...open.filter((t) => t.dueTime).map((task) => ({ kind: "task" as const, time: task.dueTime, task })),
  ];
  // sort é estável: empates de horário mantêm a ordem acima (prazo, agenda, tarefa).
  timed.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  return [
    ...timed,
    ...agenda.filter((e) => !e.time).map((e) => ({ kind: "agenda" as const, time: null, e })),
    ...open.filter((t) => !t.dueTime).map((task) => ({ kind: "task" as const, time: null, task })),
    ...done.map((task) => ({ kind: "task" as const, time: task.dueTime, task })),
  ];
}
