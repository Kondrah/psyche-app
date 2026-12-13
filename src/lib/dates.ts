/**
 * Datas de tarefas são "datas locais" (YYYY-MM-DD) e prazos são "data e hora locais"
 * (YYYY-MM-DDTHH:mm). Guardar no formato local evita que uma tarefa "de hoje" mude de dia
 * por causa do fuso horário — o que aconteceria se fosse salva em UTC.
 */
const pad = (n: number) => String(n).padStart(2, "0");

export const toLocalDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const toLocalDateTime = (d: Date): string => `${toLocalDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const today = (): string => toLocalDate(new Date());

/** Data local (YYYY-MM-DD) de um instante ISO em UTC. Cortar a string daria o dia em UTC. */
export const isoToLocalDate = (iso: string): string => toLocalDate(new Date(iso));

export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function parseLocalDateTime(s: string): Date {
  const [date, time = "00:00"] = s.split("T");
  const [h, min] = time.split(":").map(Number);
  const d = parseLocalDate(date);
  d.setHours(h || 0, min || 0, 0, 0);
  return d;
}

export function addDays(date: string, n: number): string {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() + n);
  return toLocalDate(d);
}

/** Dias corridos de `a` até `b` (b − a), contando por data local, imune a horário de verão. */
export function diffDays(a: string, b: string): number {
  const utc = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** Segunda-feira da semana que contém `date`. */
export function startOfWeek(date: string): string {
  const d = parseLocalDate(date);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return toLocalDate(d);
}

export const weekDays = (start: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(start, i));

export const isValidLocalDate = (s: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && toLocalDate(parseLocalDate(s)) === s;

export const isValidLocalDateTime = (s: string): boolean =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && toLocalDateTime(parseLocalDateTime(s)) === s;

const LOCALE = "pt-BR";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const formatLongDate = (d: Date): string =>
  capitalize(d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" }));

export const formatShortDate = (date: string): string =>
  parseLocalDate(date).toLocaleDateString(LOCALE, { day: "2-digit", month: "short" });

export const formatWeekday = (date: string, style: "short" | "long" = "short"): string =>
  capitalize(parseLocalDate(date).toLocaleDateString(LOCALE, { weekday: style }).replace(".", ""));

export const formatDateTime = (iso: string): string =>
  new Date(iso).toLocaleString(LOCALE, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** "02 nov · 18:00" — curto o bastante para a coluna de data das listas. */
export function formatDeadline(local: string): string {
  const d = parseLocalDateTime(local);
  // "14 de dez." → "14 dez". O " de " exige o espaço final para não comer o início de "dez".
  const day = d.toLocaleDateString(LOCALE, { day: "2-digit", month: "short" }).replace(/\./g, "").replace(" de ", " ");
  return `${day} · ${local.slice(11, 16)}`;
}

/** Texto relativo curto: "hoje", "amanhã", "em 3 dias", "há 2 dias". */
export function relativeDay(date: string, ref = today()): string {
  const diff = Math.round((parseLocalDate(date).getTime() - parseLocalDate(ref).getTime()) / 86_400_000);
  if (diff === 0) return "hoje";
  if (diff === 1) return "amanhã";
  if (diff === -1) return "ontem";
  return diff > 0 ? `em ${diff} dias` : `há ${-diff} dias`;
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 5) return "Boa noite";
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}
