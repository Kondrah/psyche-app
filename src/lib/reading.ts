/**
 * Ritmo de leitura e previsão de término, só a partir de sessões reais. Sem dados suficientes
 * (menos de 2 dias com leitura), não há ritmo nem previsão: a tela diz isso em vez de inventar.
 */
import { addDays, diffDays } from "./dates";

export interface ReadingSessionLite {
  date: string;
  fromPage: number;
  toPage: number;
}

/** Páginas por dia corrido desde o primeiro dia com leitura na janela até `ref` (inclusive). */
export function pagesPerDay(sessions: ReadingSessionLite[], ref: string, windowDays = 28): number | null {
  const from = addDays(ref, -(windowDays - 1));
  const recent = sessions.filter((s) => s.date >= from && s.date <= ref);
  const days = new Set(recent.map((s) => s.date));
  if (days.size < 2) return null;
  const pages = recent.reduce((a, s) => a + Math.max(0, s.toPage - s.fromPage), 0);
  if (pages <= 0) return null;
  const first = [...days].sort()[0];
  return pages / (diffDays(first, ref) + 1);
}

/** Data prevista para terminar, ou null se faltar total de páginas ou ritmo. */
export function finishForecast(current: number, total: number | null, rate: number | null, ref: string): string | null {
  if (!total || !rate || rate <= 0) return null;
  const remaining = total - current;
  if (remaining <= 0) return ref;
  return addDays(ref, Math.ceil(remaining / rate));
}
