import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { dueReminders, markNotified } from "../db/repositories/deadlines";
import { getSetting } from "../db/repositories/settings";
import { dueRoutineReminders, markRoutineNotified } from "../db/repositories/prayer";
import { formatDeadline } from "../lib/dates";
import { dueNovenaReminders, markNovenaNotified } from "../db/repositories/novenas";
import { dueTaskReminders, markTaskNotified } from "../db/repositories/tasks";
import { formatShortDate, today } from "../lib/dates";
import { setSetting } from "../db/repositories/settings";
import { overdueDeadlines } from "../db/repositories/deadlines";
import { overdueTasks, tasksOn } from "../db/repositories/tasks";
import { listRoutines, scheduledOn } from "../db/repositories/prayer";
import { listCards } from "../db/repositories/study";
import { DayCounts, digestDue, DigestConfig, DIGEST_DEFAULTS, eveningText, morningText } from "../lib/digest";

/**
 * Lembretes de prazos via notificações nativas do Windows.
 *
 * Limitação real: a verificação roda enquanto o app está aberto (a cada 30 s). Com o app
 * fechado nenhum lembrete é disparado; ao reabrir, os lembretes vencidos são exibidos.
 */
const INTERVAL_MS = 30_000;

export async function ensureNotificationPermission(): Promise<boolean> {
  if (await isPermissionGranted()) return true;
  return (await requestPermission()) === "granted";
}

/** O que a folha do dia mostraria agora, em números (para o resumo da manhã). */
export async function dayCounts(date = today()): Promise<DayCounts> {
  const [tasks, late, lateDeadlines, routines, cards] = await Promise.all([
    tasksOn(date),
    overdueTasks(date),
    overdueDeadlines(),
    listRoutines(),
    listCards({ dueOn: date }),
  ]);
  const pending = tasks.filter((t) => !t.doneAt);
  const todays = routines.filter((r) => scheduledOn(r, date));
  const timed = [
    ...pending.filter((t) => t.dueTime).map((t) => ({ time: t.dueTime!, title: t.title })),
    ...todays.filter((r) => r.time).map((r) => ({ time: r.time!, title: r.name })),
  ].sort((a, b) => a.time.localeCompare(b.time));
  return {
    tasks: pending.length,
    overdueTasks: late.length,
    overdueDeadlines: lateDeadlines.length,
    routines: todays.length,
    cards: cards.length,
    first: timed[0] ?? null,
  };
}

/** Resumo da manhã e convite da noite: uma vez por dia cada, a partir do horário escolhido. */
async function digests(now: Date): Promise<void> {
  const date = today();
  const morning = { ...DIGEST_DEFAULTS.morning, ...(await getSetting<Partial<DigestConfig>>("notifications.morning", {})) };
  const evening = { ...DIGEST_DEFAULTS.evening, ...(await getSetting<Partial<DigestConfig>>("notifications.evening", {})) };
  const sent = await getSetting<{ morning?: string; evening?: string }>("notifications.digestSent", {});
  if (digestDue(morning, now, sent.morning ?? null, date)) {
    // Marcado antes de enviar: nunca dois resumos no mesmo dia, mesmo se o envio falhar.
    await setSetting("notifications.digestSent", { ...sent, morning: date });
    const text = morningText(await dayCounts(date));
    if (text && (await ensureNotificationPermission())) sendNotification(text);
  }
  const sent2 = await getSetting<{ morning?: string; evening?: string }>("notifications.digestSent", {});
  if (digestDue(evening, now, sent2.evening ?? null, date)) {
    await setSetting("notifications.digestSent", { ...sent2, evening: date });
    const pending = (await tasksOn(date)).filter((t) => !t.doneAt).length;
    if (await ensureNotificationPermission()) sendNotification(eveningText(pending));
  }
}

async function tick(): Promise<void> {
  if (!(await getSetting("notifications.enabled", true))) return;
  await digests(new Date()).catch((e) => console.error("Resumo do dia:", e));
  const due = await dueReminders();
  const routines = await dueRoutineReminders();
  const novenas = await dueNovenaReminders();
  const tasks = await dueTaskReminders();
  if (!due.length && !routines.length && !novenas.length && !tasks.length) return;
  if (!(await ensureNotificationPermission())) return;
  for (const d of due) {
    sendNotification({ title: `Prazo: ${d.title}`, body: `Vence ${formatDeadline(d.dueAt)}` });
    await markNotified(d.id);
  }
  for (const t of tasks) {
    const when = `${t.dueDate === today() ? "hoje" : formatShortDate(t.dueDate!)}${t.dueTime ? ` às ${t.dueTime}` : ""}`;
    sendNotification({ title: `Tarefa: ${t.title}`, body: `Para ${when}${t.projectTitle ? ` · ${t.projectTitle}` : ""}` });
    await markTaskNotified(t.id);
  }
  // Lembretes da rotina de oração: um convite discreto, sem cobrança.
  for (const r of routines) sendNotification({ title: "Psyché · Orações", body: `${r.name} (${r.time})` });
  if (routines.length) await markRoutineNotified(routines.map((r) => r.id));
  for (const n of novenas) sendNotification({ title: "Psyché · Novena", body: `${n.title}: ${n.day}º dia` });
  if (novenas.length) await markNovenaNotified(novenas.map((n) => n.id));
}

export function startReminderLoop(): () => void {
  const run = () => tick().catch((e) => console.error("Lembretes:", e));
  run();
  const handle = window.setInterval(run, INTERVAL_MS);
  return () => window.clearInterval(handle);
}
