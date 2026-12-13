/**
 * Calendário: as datas que o usuário marca (tabela própria) e, por consulta, as obrigações das
 * outras áreas — prazos, contas a pagar e tarefas com data. Nada é copiado.
 */
import { getDb } from "../client";
import { addDays, isValidLocalDate, today } from "../../lib/dates";
import { emitChange } from "../../lib/events";
import { yearlyOccurrences } from "../../lib/calendar";
import { newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import { EntityRef } from "../../types/models";
import { agendaBetween } from "./agenda";
import { deadlinesBetween, isOverdue } from "./deadlines";
import { tasksBetween } from "./tasks";

/* ───────────── Datas marcadas ───────────── */

export const MARK_COLORS = ["gold", "red", "green", "blue", "violet"] as const;
export type MarkColor = (typeof MARK_COLORS)[number];

export interface Mark {
  id: string;
  title: string;
  /** Data local YYYY-MM-DD (nas anuais, a primeira vez). */
  date: string;
  /** Repete todo ano no mesmo dia (aniversários, comemorações). */
  yearly: boolean;
  color: MarkColor;
  notes: string;
}

interface Row {
  id: string;
  title: string;
  date: string;
  yearly: number;
  color: string;
  notes: string;
}

const toMark = (r: Row): Mark => ({
  id: r.id,
  title: r.title,
  date: r.date,
  yearly: !!Number(r.yearly),
  color: MARK_COLORS.includes(r.color as MarkColor) ? (r.color as MarkColor) : "gold",
  notes: r.notes,
});

export async function saveMark(input: { id?: string; title: string; date: string; yearly?: boolean; color?: MarkColor; notes?: string }): Promise<string> {
  const title = requireText(input.title, "Título da data", 200);
  if (!isValidLocalDate(input.date)) throw new ValidationError("Data inválida.");
  const color = input.color ?? "gold";
  if (!MARK_COLORS.includes(color)) throw new ValidationError("Cor inválida.");
  const params = [title, input.date, input.yearly ? 1 : 0, color, optionalText(input.notes, 5000)];
  const now = nowIso();
  const id = input.id ?? newId();
  if (input.id) await getDb().execute("UPDATE calendar_marks SET title = ?, date = ?, yearly = ?, color = ?, notes = ?, updated_at = ? WHERE id = ?", [...params, now, id]);
  else
    await getDb().execute("INSERT INTO calendar_marks (title, date, yearly, color, notes, id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [...params, id, now, now]);
  emitChange("calendar");
  return id;
}

export async function deleteMark(id: string): Promise<void> {
  await getDb().execute("DELETE FROM calendar_marks WHERE id = ?", [id]);
  emitChange("calendar");
}

/* ───────────── O que aparece no calendário ───────────── */

export const CALENDAR_SOURCES = ["mark", "deadline", "bill", "task"] as const;
export type CalendarSource = (typeof CALENDAR_SOURCES)[number];

export const CALENDAR_LABEL: Record<CalendarSource, string> = {
  mark: "Datas marcadas",
  deadline: "Prazos",
  bill: "Contas a pagar",
  task: "Tarefas",
};

/** As tarefas ficam ocultas de início: o calendário é para as obrigações principais. */
export const DEFAULT_CALENDAR_SOURCES: CalendarSource[] = ["mark", "deadline", "bill"];

export interface CalendarEntry {
  key: string;
  source: CalendarSource;
  date: string;
  time: string | null;
  title: string;
  detail: string;
  done: boolean;
  overdue: boolean;
  /** Só nas datas marcadas. */
  mark?: Mark;
  /** Prazo ou tarefa a abrir. */
  ref?: EntityRef;
  /** Área a abrir (contas). */
  route?: string;
}

/** Entradas entre `from` e `to` (inclusive), por data; no mesmo dia, marcadas, prazos, contas e tarefas. */
export async function calendarBetween(from: string, to: string, sources: readonly CalendarSource[], ref = today()): Promise<CalendarEntry[]> {
  const out: CalendarEntry[] = [];

  if (sources.includes("mark")) {
    const rows = await getDb().select<Row>(
      "SELECT id, title, date, yearly, color, notes FROM calendar_marks WHERE date <= ? AND (yearly = 1 OR date >= ?) ORDER BY title",
      [to, from],
    );
    for (const m of rows.map(toMark))
      for (const date of m.yearly ? yearlyOccurrences(m.date, from, to) : [m.date]) {
        const years = Number(date.slice(0, 4)) - Number(m.date.slice(0, 4));
        out.push({
          key: `mark:${m.id}:${date}`,
          source: "mark",
          date,
          time: null,
          title: m.title,
          detail: m.yearly ? (years > 0 ? `todo ano · ${years} ${years === 1 ? "ano" : "anos"}` : "todo ano") : "",
          done: false,
          overdue: false,
          mark: m,
        });
      }
  }

  if (sources.includes("deadline"))
    for (const d of await deadlinesBetween(`${from}T00:00`, `${addDays(to, 1)}T00:00`))
      out.push({
        key: `deadline:${d.id}`,
        source: "deadline",
        date: d.dueAt.slice(0, 10),
        time: d.dueAt.slice(11, 16),
        title: d.title,
        detail: d.doneAt ? "prazo concluído" : isOverdue(d) ? "prazo atrasado" : "prazo",
        done: !!d.doneAt,
        overdue: isOverdue(d),
        ref: { type: "deadline", id: d.id },
      });

  if (sources.includes("bill"))
    for (const b of await agendaBetween(from, to, { ref, sources: ["finance"] }))
      if (b.direction === "out")
        out.push({ key: b.key, source: "bill", date: b.date, time: null, title: b.title, detail: b.detail, done: false, overdue: b.overdue, route: b.route });

  if (sources.includes("task"))
    for (const t of await tasksBetween(from, to))
      out.push({
        key: `task:${t.id}`,
        source: "task",
        date: t.dueDate!,
        time: t.dueTime,
        title: t.title,
        detail: t.doneAt ? "tarefa concluída" : "tarefa",
        done: !!t.doneAt,
        overdue: !t.doneAt && t.dueDate! < ref,
        ref: { type: "task", id: t.id },
      });

  const rank = (e: CalendarEntry) => (e.done ? 10 : 0) + CALENDAR_SOURCES.indexOf(e.source);
  return out.sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b) || (a.time ?? "").localeCompare(b.time ?? "") || a.title.localeCompare(b.title, "pt-BR"));
}
