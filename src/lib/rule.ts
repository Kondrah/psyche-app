/** Regra de vida: contas puras sobre os blocos do horário (testadas em tests/rule.test.ts). */
export type RuleKind = "prayer" | "study" | "work" | "rest" | "other";

export const RULE_KIND_LABEL: Record<RuleKind, string> = {
  prayer: "Oração",
  study: "Estudo",
  work: "Trabalho",
  rest: "Descanso",
  other: "Outro",
};

export interface RuleBlock {
  id: string;
  kind: RuleKind;
  label: string;
  /** "HH:MM" */
  start: string;
  end: string;
  /** Domingo..sábado, "1" = vale nesse dia. */
  days: string;
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const validTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Duração em minutos; um bloco que passa da meia-noite (22:00–06:00) conta até o fim. */
export const blockMinutes = (b: Pick<RuleBlock, "start" | "end">) => {
  const d = toMin(b.end) - toMin(b.start);
  return d > 0 ? d : d + 24 * 60;
};

const weekday = (date: string) => new Date(`${date}T12:00:00`).getDay();

export const blocksOn = (blocks: RuleBlock[], date: string) =>
  blocks.filter((b) => b.days[weekday(date)] === "1").sort((a, b) => a.start.localeCompare(b.start));

/** Minutos planejados por tipo num conjunto de dias. */
export function plannedByKind(blocks: RuleBlock[], dates: string[]): Record<RuleKind, number> {
  const out: Record<RuleKind, number> = { prayer: 0, study: 0, work: 0, rest: 0, other: 0 };
  for (const d of dates) for (const b of blocksOn(blocks, d)) out[b.kind] += blockMinutes(b);
  return out;
}

/** Minutos de um intervalo real [início, fim] (instantes ISO) que caem dentro do bloco no dia `date`. */
export function overlapMinutes(b: Pick<RuleBlock, "start" | "end">, date: string, startedAt: string, endedAt: string): number {
  const s = new Date(`${date}T${b.start}:00`).getTime();
  const e = s + blockMinutes(b) * 60_000;
  const a = Math.max(s, Date.parse(startedAt));
  const z = Math.min(e, Date.parse(endedAt));
  return z > a ? Math.round((z - a) / 60_000) : 0;
}

/**
 * O bloco em curso e o próximo, para a faixa "Agora / Próximo" da folha do dia. `hm` é a hora
 * local ("HH:MM"). Blocos que passam da meia-noite valem até o fim, no dia em que começam.
 */
export function nowAndNext(blocks: RuleBlock[], date: string, hm: string): { now: RuleBlock | null; next: RuleBlock | null } {
  const day = blocksOn(blocks, date);
  const t = toMin(hm);
  const current = day.find((b) => {
    const s = toMin(b.start);
    return t >= s && t < s + blockMinutes(b);
  });
  const next = day.find((b) => toMin(b.start) > t && b !== current) ?? null;
  return { now: current ?? null, next };
}
