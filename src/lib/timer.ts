/**
 * Cronômetro de estudos baseado em instantes, não em "ticks". O tempo decorrido é sempre
 * `acumulado + (agora − retomadoEm)`. Por isso fica correto com a janela em segundo plano (quando o
 * navegador desacelera os temporizadores), ao recarregar a interface ou ao fechar e reabrir o app:
 * o estado é salvo no banco e recalculado a partir do relógio.
 */
export type TimerMode = "pomodoro" | "countdown" | "free";
export type TimerPhase = "focus" | "break";

export interface TimerConfig {
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLong: number;
  countdownMinutes: number;
}

export const DEFAULT_TIMER: TimerConfig = { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLong: 4, countdownMinutes: 50 };

export interface TimerState {
  mode: TimerMode;
  phase: TimerPhase;
  /** Epoch em ms de quando o trecho atual começou a contar; null = pausado. */
  runningSince: number | null;
  /** Tempo já contado da fase atual antes do último início/retomada. */
  accumulatedMs: number;
  /** Tempo de foco das fases anteriores desta sessão (Pomodoro). */
  focusBankMs: number;
  /** Primeira vez que a sessão começou (para registrar o início). */
  sessionStartedAt: number;
  cycle: number;
  subjectId: string | null;
  topicId: string | null;
  plannedId: string | null;
  goal: string;
  /** Foco numa tarefa (fora de Estudos): ao encerrar, o tempo vai para a tarefa. */
  taskId?: string | null;
  config: TimerConfig;
}

export function startTimer(
  mode: TimerMode,
  config: TimerConfig,
  ctx: { subjectId: string | null; topicId: string | null; plannedId: string | null; goal: string; taskId?: string | null },
  now = Date.now(),
): TimerState {
  return { mode, phase: "focus", runningSince: now, accumulatedMs: 0, focusBankMs: 0, sessionStartedAt: now, cycle: 1, ...ctx, config };
}

export const phaseElapsed = (s: TimerState, now = Date.now()): number => s.accumulatedMs + (s.runningSince != null ? Math.max(0, now - s.runningSince) : 0);

/** Duração-alvo da fase atual em ms, ou null no modo livre. */
export function phaseTarget(s: TimerState): number | null {
  if (s.mode === "free") return null;
  if (s.mode === "countdown") return s.config.countdownMinutes * 60_000;
  if (s.phase === "focus") return s.config.focusMinutes * 60_000;
  const long = s.cycle % s.config.cyclesBeforeLong === 0;
  return (long ? s.config.longBreakMinutes : s.config.breakMinutes) * 60_000;
}

export const pauseTimer = (s: TimerState, now = Date.now()): TimerState =>
  s.runningSince != null ? { ...s, accumulatedMs: phaseElapsed(s, now), runningSince: null } : s;

export const resumeTimer = (s: TimerState, now = Date.now()): TimerState => (s.runningSince != null ? s : { ...s, runningSince: now });

/** Tempo efetivo de estudo (somente foco; pausas e intervalos não contam). */
export function focusElapsed(s: TimerState, now = Date.now()): number {
  return s.focusBankMs + (s.phase === "focus" ? Math.min(phaseElapsed(s, now), phaseTarget(s) ?? Infinity) : 0);
}

/** Avança para a próxima fase do Pomodoro (foco → intervalo → foco…), já contando. */
export function nextPhase(s: TimerState, now = Date.now()): TimerState {
  if (s.phase === "focus") {
    return { ...s, phase: "break", focusBankMs: focusElapsed(s, now), accumulatedMs: 0, runningSince: now };
  }
  return { ...s, phase: "focus", cycle: s.cycle + 1, accumulatedMs: 0, runningSince: now };
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function formatMinutes(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
