/**
 * Exame do dia (relatório externo, ideia 2): um resumo que só um app com as cinco áreas consegue
 * montar, seguido de perguntas escritas pelo próprio usuário, e salvo no Diário.
 *
 * Nada é gerado: o resumo são contagens dos registros do dia; as perguntas são do usuário (o
 * ponto de partida opcional são só os títulos dos 5 passos do exame inaciano, Exercícios
 * Espirituais n. 43).
 */
import { getDb } from "../client";
import { addDays, isoToLocalDate, toLocalDate } from "../../lib/dates";
import { liturgicalDay, SEASON_LABEL } from "../../lib/liturgy";
import { formatMoney } from "../../lib/money";
import { wordCount } from "../../lib/text";
import { createPrayerItem, getRosaryLog, listRoutines, routineLog, scheduledOn } from "./prayer";
import { getSetting, setDailyFocus, setSetting } from "./settings";
import { minutesByDay, reviewsByDay } from "./study";

const db = () => getDb();

export interface DaySummary {
  date: string;
  studyMinutes: number;
  reviews: number;
  tasksDone: number;
  tasksOpen: number;
  spent: number;
  received: number;
  prayersDone: number;
  prayersPlanned: number;
  rosary: boolean;
  pagesWritten: number;
  wordsWritten: number;
}

/** Intervalo [início, fim) do dia local em ISO, para comparar com instantes gravados em UTC. */
function dayBounds(date: string): [string, string] {
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(`${addDays(date, 1)}T00:00:00`);
  return [start.toISOString(), end.toISOString()];
}

export async function daySummary(date: string): Promise<DaySummary> {
  const [from, to] = dayBounds(date);
  const [mins, reviews] = await Promise.all([minutesByDay(date, date), reviewsByDay(date, date)]);
  const [t] = await db().select<{ done: number; open: number }>(
    `SELECT SUM(CASE WHEN done_at >= ? AND done_at < ? THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN due_date = ? AND done_at IS NULL THEN 1 ELSE 0 END) AS open FROM tasks`,
    [from, to, date],
  );
  // Gastos do dia como o usuário os viveu (data da compra), inclusive no cartão; transferências e
  // pagamentos de fatura não são gasto.
  const [m] = await db().select<{ spent: number | null; received: number | null }>(
    `SELECT SUM(CASE WHEN kind = 'expense' THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END) AS spent,
            SUM(CASE WHEN kind = 'income' THEN amount ELSE 0 END) AS received
     FROM fin_transactions WHERE date = ? AND status = 'cleared'`,
    [date],
  );
  const routines = (await listRoutines()).filter((r) => scheduledOn(r, date));
  const log = await routineLog(date, date);
  const rosary = (await getRosaryLog()).some((r) => r.date === date);
  const notes = await db().select<{ content: string; created_at: string }>(
    "SELECT content, created_at FROM items WHERE kind IN ('note','knowledge') AND updated_at >= ? AND updated_at < ?",
    [from, to],
  );
  return {
    date,
    studyMinutes: Math.round(mins.get(date) ?? 0),
    reviews: reviews.reduce((a, r) => a + r.total, 0),
    tasksDone: Number(t?.done ?? 0),
    tasksOpen: Number(t?.open ?? 0),
    spent: Math.max(0, Number(m?.spent ?? 0)),
    received: Number(m?.received ?? 0),
    prayersDone: routines.filter((r) => log.has(`${r.id}:${date}`)).length,
    prayersPlanned: routines.length,
    rosary,
    pagesWritten: notes.length,
    // Só as páginas criadas hoje contam palavras inteiras; editar uma página antiga não é "escrever 2 mil palavras".
    wordsWritten: notes.filter((n) => isoToLocalDate(n.created_at) === date).reduce((a, n) => a + wordCount(n.content), 0),
  };
}

const minutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);

/** O resumo em frases curtas (só o que aconteceu; dias vazios não viram cobrança). */
export function summaryLines(s: DaySummary): string[] {
  const out: string[] = [];
  if (s.studyMinutes) out.push(`${minutes(s.studyMinutes)} de estudo`);
  if (s.reviews) out.push(`${s.reviews} ${s.reviews === 1 ? "cartão revisado" : "cartões revisados"}`);
  if (s.tasksDone) out.push(`${s.tasksDone} ${s.tasksDone === 1 ? "tarefa concluída" : "tarefas concluídas"}`);
  if (s.spent) out.push(`${formatMoney(s.spent)} em gastos`);
  if (s.received) out.push(`${formatMoney(s.received)} recebidos`);
  if (s.prayersPlanned) out.push(`oração: ${s.prayersDone} de ${s.prayersPlanned} da rotina`);
  if (s.rosary) out.push("terço rezado");
  if (s.pagesWritten) out.push(`${s.pagesWritten} ${s.pagesWritten === 1 ? "página escrita ou revista" : "páginas escritas ou revistas"}${s.wordsWritten ? ` (${s.wordsWritten} palavras novas)` : ""}`);
  return out;
}

/* ───────────── Perguntas do exame (do usuário) ───────────── */

const PROMPTS_KEY = "examen.prompts";

/** Títulos dos 5 passos do exame de consciência de Santo Inácio (Exercícios Espirituais, n. 43). */
export const IGNATIAN_STEPS = ["Gratidão", "Pedir luz", "Rever o dia", "Pedir perdão", "Propósito para amanhã"];

export const getExamenPrompts = () => getSetting<string[]>(PROMPTS_KEY, []);
export const setExamenPrompts = (prompts: string[]) =>
  setSetting(
    PROMPTS_KEY,
    prompts.map((p) => p.trim()).filter(Boolean).slice(0, 12),
  );

/** Já existe exame salvo hoje? (para abrir em vez de duplicar) */
export async function examenOf(date: string): Promise<string | null> {
  const [from, to] = dayBounds(date);
  const [r] = await db().select<{ id: string }>(
    `SELECT i.id FROM items i JOIN prayer_meta m ON m.item_id = i.id
     WHERE i.kind = 'prayer' AND i.subtype = 'journal' AND m.category = 'exame' AND i.created_at >= ? AND i.created_at < ? LIMIT 1`,
    [from, to],
  );
  return r?.id ?? null;
}

/** Salva o exame no Diário (com o dia litúrgico) e, se houver, o foco de amanhã. */
export async function saveExamen(date: string, answers: { prompt: string; text: string }[], tomorrowFocus: string, summary: string[]): Promise<string> {
  const lit = liturgicalDay(date);
  const pretty = new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
  const lines = [
    `*${lit.celebration.rank === "weekday" || lit.celebration.rank === "sunday" ? lit.temporal : lit.celebration.name} · ${SEASON_LABEL[lit.season]}*`,
    "",
    ...(summary.length ? ["**O dia:** " + summary.join(" · "), ""] : []),
    ...answers.filter((a) => a.text.trim()).flatMap((a) => [`## ${a.prompt}`, "", a.text.trim(), ""]),
    ...(tomorrowFocus.trim() ? ["## Foco de amanhã", "", tomorrowFocus.trim(), ""] : []),
  ];
  const item = await createPrayerItem("journal", { title: `Exame · ${pretty}`, content: lines.join("\n").trim(), category: "exame" });
  if (tomorrowFocus.trim()) await setDailyFocus(addDays(date, 1), tomorrowFocus.trim());
  return item.id;
}

export const localToday = () => toLocalDate(new Date());
