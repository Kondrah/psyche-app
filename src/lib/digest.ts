/**
 * Resumo da manhã e convite da noite: textos curtos para as notificações do Windows, montados a
 * partir das contagens do dia. Sem React e sem banco, para testar.
 */

export interface DigestConfig {
  enabled: boolean;
  /** HH:MM */
  time: string;
}

export const DIGEST_DEFAULTS = {
  morning: { enabled: false, time: "07:00" } as DigestConfig,
  evening: { enabled: false, time: "21:00" } as DigestConfig,
};

export interface DayCounts {
  tasks: number;
  overdueTasks: number;
  overdueDeadlines: number;
  /** Primeiro compromisso com horário (tarefa, rotina ou prazo). */
  first?: { time: string; title: string } | null;
  cards: number;
  routines: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Hoje: 4 tarefas · 1 prazo vencido · 3 cartões" (ou null quando não há nada a dizer). */
export function morningText(c: DayCounts): { title: string; body: string } | null {
  const bits: string[] = [];
  if (c.tasks) bits.push(plural(c.tasks, "tarefa", "tarefas"));
  if (c.overdueTasks) bits.push(plural(c.overdueTasks, "atrasada", "atrasadas"));
  if (c.overdueDeadlines) bits.push(plural(c.overdueDeadlines, "prazo vencido", "prazos vencidos"));
  if (c.routines) bits.push(plural(c.routines, "oração na rotina", "orações na rotina"));
  if (c.cards) bits.push(plural(c.cards, "cartão para revisar", "cartões para revisar"));
  if (!bits.length) return null;
  const first = c.first ? `Primeiro: ${c.first.time} ${c.first.title}. ` : "";
  return { title: "Psyché · A folha do dia", body: `${first}${bits.join(" · ")}` };
}

/** Convite discreto da noite; diz o que ficou pendente, sem cobrança. */
export function eveningText(pending: number): { title: string; body: string } {
  return {
    title: "Psyché · Exame do dia",
    body: pending ? `${plural(pending, "tarefa ficou", "tarefas ficaram")} para amanhã. Um momento para rever o dia?` : "Um momento para rever o dia?",
  };
}

/**
 * Deve enviar agora? Uma vez por dia, a partir do horário escolhido, até o fim do dia. Quem abre
 * o app depois do horário ainda recebe (a menos que já tenha recebido hoje).
 */
export function digestDue(cfg: DigestConfig, now: Date, lastSentDate: string | null, today: string): boolean {
  if (!cfg.enabled || lastSentDate === today) return false;
  const [h, m] = cfg.time.split(":").map(Number);
  return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}
