/**
 * FSRS (Free Spaced Repetition Scheduler) como alternativa opcional ao SM-2, pela biblioteca
 * ts-fsrs. Configurado para ser determinístico (sem "fuzz") e em dias inteiros (sem passos de
 * minutos), como o resto do app. As notas do app (0–3) correspondem a Again/Hard/Good/Easy.
 */
import { createEmptyCard, fsrs, generatorParameters, type Card, type Grade as FGrade, type State } from "ts-fsrs";
import { Grade, NEW_CARD, schedule, SrsState } from "./srs";
import { addDays, toLocalDate } from "./dates";

export type Algorithm = "sm2" | "fsrs";

const engine = fsrs(generatorParameters({ enable_fuzz: false, enable_short_term: false }));

/** Estado FSRS guardado como JSON no cartão. */
export interface FsrsState {
  due: string;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview: string | null;
}

const toCard = (s: FsrsState | null, now: Date): Card =>
  s
    ? {
        ...createEmptyCard(now),
        due: new Date(s.due),
        stability: s.stability,
        difficulty: s.difficulty,
        scheduled_days: s.scheduledDays,
        reps: s.reps,
        lapses: s.lapses,
        state: s.state as State,
        last_review: s.lastReview ? new Date(s.lastReview) : undefined,
      }
    : createEmptyCard(now);

const fromCard = (c: Card): FsrsState => ({
  due: c.due.toISOString(),
  stability: c.stability,
  difficulty: c.difficulty,
  scheduledDays: c.scheduled_days,
  reps: c.reps,
  lapses: c.lapses,
  state: c.state,
  lastReview: c.last_review ? c.last_review.toISOString() : null,
});

export function fsrsNext(s: FsrsState | null, grade: Grade, now: Date): FsrsState {
  return fromCard(engine.next(toCard(s, now), now, (grade + 1) as FGrade).card);
}

/** Data local da próxima revisão segundo o FSRS. */
export const fsrsDue = (s: FsrsState) => toLocalDate(new Date(s.due));

/** Refaz o histórico de um cartão com os dois algoritmos (para trocar de algoritmo sem perder nada). */
export function replay(reviews: { reviewedAt: string; grade: Grade }[]): { sm2: SrsState & { due: string | null }; fsrs: FsrsState | null } {
  let sm2: SrsState = NEW_CARD;
  let f: FsrsState | null = null;
  let due: string | null = null;
  for (const r of reviews) {
    const at = new Date(r.reviewedAt);
    sm2 = schedule(sm2, r.grade);
    due = addDays(toLocalDate(at), sm2.interval);
    f = fsrsNext(f, r.grade, at);
  }
  return { sm2: { ...sm2, due }, fsrs: f };
}
