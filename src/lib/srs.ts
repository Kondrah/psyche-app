/**
 * Revisão espaçada: variante simplificada do SM-2 (algoritmo de Piotr Woźniak, base do
 * SuperMemo e do Anki).
 *
 * Cada cartão tem uma "facilidade" (ease, começa em 2,5) e um intervalo em dias. Depois de cada
 * revisão o usuário diz como foi:
 * - 0 Errei: o cartão volta para amanhã, a facilidade cai 0,2 e conta um lapso.
 * - 1 Difícil: o intervalo cresce pouco (×1,2) e a facilidade cai 0,15.
 * - 2 Bom: os primeiros passos são `steps` (1 e depois 3 dias); depois, intervalo × facilidade.
 * - 3 Fácil: como "Bom", com um bônus (×1,3) e a facilidade sobe 0,15.
 * A facilidade nunca fica abaixo de 1,3 e o intervalo nunca passa de `maxInterval`.
 *
 * Isto organiza quando rever um conteúdo. Não garante memorização.
 */
export type Grade = 0 | 1 | 2 | 3;

export const GRADE_LABEL: Record<Grade, string> = { 0: "Errei", 1: "Difícil", 2: "Bom", 3: "Fácil" };

export interface SrsState {
  ease: number;
  interval: number;
  reps: number;
  lapses: number;
}

export interface SrsConfig {
  steps: [number, number];
  easyBonus: number;
  maxInterval: number;
}

export const DEFAULT_SRS: SrsConfig = { steps: [1, 3], easyBonus: 1.3, maxInterval: 365 };

export const NEW_CARD: SrsState = { ease: 2.5, interval: 0, reps: 0, lapses: 0 };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function schedule(s: SrsState, grade: Grade, cfg: SrsConfig = DEFAULT_SRS): SrsState {
  let { ease, interval, reps, lapses } = s;
  if (grade === 0) {
    return { ease: round2(Math.max(1.3, ease - 0.2)), interval: 1, reps: 0, lapses: lapses + 1 };
  }
  if (grade === 1) {
    interval = reps === 0 ? cfg.steps[0] : Math.max(interval + 1, Math.round(interval * 1.2));
    ease = Math.max(1.3, ease - 0.15);
  } else {
    const base = reps === 0 ? cfg.steps[0] : reps === 1 ? cfg.steps[1] : Math.round(interval * ease);
    interval = grade === 3 ? Math.max(base + 1, Math.round(base * cfg.easyBonus)) : base;
    if (grade === 3) ease += 0.15;
  }
  return { ease: round2(ease), interval: Math.min(cfg.maxInterval, Math.max(1, interval)), reps: reps + 1, lapses };
}
