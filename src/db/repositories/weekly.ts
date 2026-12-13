/**
 * Revisão semanal (ritual de domingo): o que as áreas registraram nos últimos 7 dias e o que vem
 * nos próximos 7, sempre contado dos registros. Termina com as perguntas do próprio usuário e é
 * salva no Diário, como o Exame do dia.
 */
import { getDb } from "../client";
import { addDays, formatShortDate } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { inboxCount } from "./capture";
import { deadlinesBetween } from "./deadlines";
import { categoryTotals, getBudgets, listFinCategories } from "./finance";
import { createPrayerItem, listRoutines, routineLog, scheduledOn } from "./prayer";
import { getSetting, setSetting } from "./settings";
import { getStudyGoals, minutesByDay } from "./study";
import { listProjects } from "./projects";

export interface WeekReview {
  from: string;
  to: string;
  inbox: number;
  deadlines: { id: string; title: string; dueAt: string }[];
  budget: { month: string; planned: number; spent: number; over: { name: string; planned: number; spent: number }[] } | null;
  study: { minutes: number; goal: number | null };
  prayer: { done: number; planned: number; days: number };
  intentions: { open: number; prayed: number; answered: number };
  projects: { active: number; stalled: { id: string; title: string }[]; overdue: { id: string; title: string; n: number }[] };
}

/** Semana que termina em `ref` (inclusive): de ref−6 a ref. */
export async function weekReview(ref: string): Promise<WeekReview> {
  const from = addDays(ref, -6);
  const db = getDb();
  const next = (await deadlinesBetween(addDays(ref, 1), addDays(ref, 8))).filter((d) => !d.doneAt);

  const month = ref.slice(0, 7);
  const budgets = await getBudgets(month);
  let budget: WeekReview["budget"] = null;
  if (budgets.size) {
    const spentBy = new Map((await categoryTotals(month, month)).map((c) => [c.categoryId, c.total]));
    const names = new Map((await listFinCategories()).map((c) => [c.id, c.name]));
    const rows = [...budgets].map(([id, planned]) => ({ name: names.get(id) ?? "Sem nome", planned, spent: Math.max(0, spentBy.get(id) ?? 0) }));
    budget = {
      month,
      planned: rows.reduce((a, r) => a + r.planned, 0),
      spent: rows.reduce((a, r) => a + r.spent, 0),
      over: rows.filter((r) => r.spent > r.planned).sort((a, b) => b.spent - b.planned - (a.spent - a.planned)),
    };
  }

  const mins = await minutesByDay(from, ref);
  const goals = await getStudyGoals();

  const routines = await listRoutines();
  const log = await routineLog(from, ref);
  let planned = 0;
  let done = 0;
  const daysWith = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    for (const r of routines) {
      if (!scheduledOn(r, d)) continue;
      planned++;
      if (log.has(`${r.id}:${d}`)) {
        done++;
        daysWith.add(d);
      }
    }
  }

  const [it] = await db.select<{ open: number; answered: number }>(
    `SELECT SUM(status = 'open') AS open,
            SUM(status = 'answered' AND closed_at >= ? AND closed_at < ?) AS answered FROM prayer_intentions`,
    [new Date(`${from}T00:00:00`).toISOString(), new Date(`${addDays(ref, 1)}T00:00:00`).toISOString()],
  );
  const projects = (await listProjects(ref)).filter((p) => p.status === "active");
  const [pr] = await db.select<{ n: number }>("SELECT COUNT(DISTINCT intention_id) AS n FROM prayer_intention_log WHERE date BETWEEN ? AND ?", [from, ref]);

  return {
    from,
    to: ref,
    inbox: await inboxCount(),
    deadlines: next.map((d) => ({ id: d.id, title: d.title, dueAt: d.dueAt })),
    budget,
    study: { minutes: Math.round([...mins.values()].reduce((a, b) => a + b, 0)), goal: goals.weeklyMinutes },
    prayer: { done, planned, days: daysWith.size },
    intentions: { open: Number(it?.open ?? 0), prayed: Number(pr?.n ?? 0), answered: Number(it?.answered ?? 0) },
    projects: {
      active: projects.length,
      stalled: projects.filter((p) => !p.nextAction).map((p) => ({ id: p.id, title: p.title })),
      overdue: projects.filter((p) => p.overdue > 0).map((p) => ({ id: p.id, title: p.title, n: p.overdue })),
    },
  };
}

const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);

/** O resumo em frases curtas, para o Diário. */
export function weekLines(w: WeekReview): string[] {
  const out: string[] = [];
  out.push(w.inbox ? `${w.inbox} ${w.inbox === 1 ? "item" : "itens"} na Triagem` : "Triagem vazia");
  out.push(w.deadlines.length ? `${w.deadlines.length} ${w.deadlines.length === 1 ? "prazo" : "prazos"} na próxima semana` : "nenhum prazo na próxima semana");
  if (w.budget) out.push(`orçamento do mês: ${formatMoney(w.budget.spent)} de ${formatMoney(w.budget.planned)}`);
  out.push(`${hm(w.study.minutes)} de estudo${w.study.goal ? ` (meta: ${hm(w.study.goal)})` : ""}`);
  if (w.prayer.planned) out.push(`rotina de oração: ${w.prayer.done} de ${w.prayer.planned}, em ${w.prayer.days} de 7 dias`);
  if (w.intentions.open || w.intentions.answered) out.push(`${w.intentions.open} ${w.intentions.open === 1 ? "intenção" : "intenções"} em oração${w.intentions.answered ? `, ${w.intentions.answered} ${w.intentions.answered === 1 ? "atendida" : "atendidas"} na semana` : ""}`);
  if (w.projects.active) out.push(`${w.projects.active} ${w.projects.active === 1 ? "projeto" : "projetos"} em andamento${w.projects.stalled.length ? `, ${w.projects.stalled.length} sem próxima ação` : ""}`);
  return out;
}

/* ───────────── Perguntas (do usuário, no máximo 3) ───────────── */

const PROMPTS_KEY = "weekly.prompts";
export const getWeeklyPrompts = () => getSetting<string[]>(PROMPTS_KEY, []);
export const setWeeklyPrompts = (prompts: string[]) =>
  setSetting(
    PROMPTS_KEY,
    prompts.map((p) => p.trim()).filter(Boolean).slice(0, 3),
  );

export async function saveWeeklyReview(w: WeekReview, answers: { prompt: string; text: string }[]): Promise<string> {
  const lines = [
    `*Semana de ${formatShortDate(w.from)} a ${formatShortDate(w.to)}*`,
    "",
    "**A semana:** " + weekLines(w).join(" · "),
    "",
    ...answers.filter((a) => a.text.trim()).flatMap((a) => [`## ${a.prompt}`, "", a.text.trim(), ""]),
  ];
  const item = await createPrayerItem("journal", {
    title: `Revisão da semana · ${formatShortDate(w.from)} a ${formatShortDate(w.to)}`,
    content: lines.join("\n").trim(),
    category: "revisão semanal",
  });
  return item.id;
}
