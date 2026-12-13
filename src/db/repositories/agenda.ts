/**
 * Agenda integrada: o que os microcosmos preveem para um intervalo de dias, para Hoje, Semana,
 * Prazos e Início. Tudo é **consulta** às tabelas de cada área; nada é copiado. Concluir uma
 * entrada atua na própria área (ex.: marcar a rotina de oração como feita).
 *
 * Fontes:
 * - Estudos: sessões planejadas sem tarefa vinculada (as que têm tarefa já aparecem como tarefa)
 *   e cartões de revisão vencidos (só no dia de referência);
 * - Tesouro: movimentações previstas e faturas com saldo a pagar (`upcoming`);
 * - Orações: rotinas ativas previstas para cada dia, com o registro de feitas.
 */
import { addDays, today } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { upcoming } from "./finance";
import { listRoutines, routineLog, scheduledOn } from "./prayer";
import { listCards, listSessions, listSubjects } from "./study";

export type AgendaSource = "study" | "review" | "finance" | "prayer";

export const AGENDA_SOURCES: AgendaSource[] = ["study", "review", "finance", "prayer"];

export const AGENDA_LABEL: Record<AgendaSource, string> = {
  study: "Estudos",
  review: "Revisão",
  finance: "Finanças",
  prayer: "Orações",
};

export interface AgendaEntry {
  /** Chave estável (fonte + id + data). */
  key: string;
  source: AgendaSource;
  /** Data local YYYY-MM-DD. */
  date: string;
  /** HH:MM, quando a fonte tem horário. */
  time: string | null;
  title: string;
  detail: string;
  /** Rota da área de origem (onde a entrada é tratada). */
  route: string;
  done: boolean;
  /** Data já passou e não foi concluída (só contas a pagar). */
  overdue: boolean;
  /** Id da rotina de oração, para marcar como feita direto da agenda. */
  routineId?: string;
  amount?: number;
  direction?: "in" | "out";
  /** Sessão planejada e matéria, para iniciar o cronômetro direto da agenda (▶). */
  sessionId?: string;
  subjectId?: string | null;
  goal?: string;
}

export interface AgendaOptions {
  /** Dia de referência ("hoje"); define atraso e o dia das revisões. */
  ref?: string;
  /** Inclui contas com vencimento anterior a `from` ainda em aberto. */
  overdue?: boolean;
  sources?: AgendaSource[];
}

const daysBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
};

const byDateTime = (a: AgendaEntry, b: AgendaEntry) =>
  a.date.localeCompare(b.date) || (a.time ?? "99:99").localeCompare(b.time ?? "99:99") || a.title.localeCompare(b.title, "pt-BR");

/** Entradas da agenda entre `from` e `to` (inclusive), ordenadas por data e horário. */
export async function agendaBetween(from: string, to: string, opts: AgendaOptions = {}): Promise<AgendaEntry[]> {
  const ref = opts.ref ?? today();
  const want = new Set(opts.sources ?? AGENDA_SOURCES);
  const out: AgendaEntry[] = [];

  if (want.has("study")) {
    const [sessions, subjects] = await Promise.all([listSessions({ from, to, status: "planned" }), listSubjects(true)]);
    const name = new Map(subjects.map((s) => [s.id, s.name]));
    for (const s of sessions) {
      if (s.taskId) continue;
      const subject = s.subjectId ? (name.get(s.subjectId) ?? "Matéria") : "Estudo livre";
      out.push({
        key: `study:${s.id}`,
        source: "study",
        date: s.date,
        time: null,
        title: s.goal ? `${subject}: ${s.goal}` : subject,
        detail: s.plannedMinutes ? `sessão planejada · ${s.plannedMinutes} min` : "sessão planejada",
        route: "/estudos/planejador",
        done: false,
        overdue: false,
        sessionId: s.id,
        subjectId: s.subjectId,
        goal: s.goal,
      });
    }
  }

  if (want.has("review") && ref >= from && ref <= to) {
    // Mesma regra da fila de revisão (exclui matérias arquivadas e cartões suspensos).
    const due = (await listCards({ dueOn: ref })).length;
    if (due > 0)
      out.push({
        key: `review:${ref}`,
        source: "review",
        date: ref,
        time: null,
        title: `${due} ${due === 1 ? "cartão" : "cartões"} para revisar`,
        detail: "revisão espaçada",
        route: "/estudos/revisao",
        done: false,
        overdue: false,
      });
  }

  if (want.has("finance")) {
    const horizon = Math.max(0, Math.round((new Date(`${to}T12:00`).getTime() - new Date(`${ref}T12:00`).getTime()) / 86_400_000));
    for (const u of await upcoming(horizon, ref)) {
      const late = u.date < ref;
      if (u.date > to) continue;
      if (u.date < from && !(opts.overdue && late)) continue;
      out.push({
        key: `fin:${u.key}`,
        source: "finance",
        date: u.date,
        time: null,
        title: u.label,
        detail: `${u.direction === "in" ? "a receber" : "a pagar"} · ${formatMoney(u.amount)}`,
        route: u.source === "statement" ? "/tesouro/cartoes" : "/tesouro/movimentacoes",
        done: false,
        overdue: late && u.direction === "out",
        amount: u.amount,
        direction: u.direction,
      });
    }
  }

  if (want.has("prayer")) {
    const routines = await listRoutines();
    if (routines.length) {
      const log = await routineLog(from, to);
      for (const date of daysBetween(from, to))
        for (const r of routines)
          if (scheduledOn(r, date))
            out.push({
              key: `prayer:${r.id}:${date}`,
              source: "prayer",
              date,
              time: r.time,
              title: r.name,
              detail: "rotina de oração",
              route: "/oracoes/rotina",
              done: log.has(`${r.id}:${date}`),
              overdue: false,
              routineId: r.id,
            });
    }
  }

  return out.sort(byDateTime);
}
