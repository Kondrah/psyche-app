/**
 * Luz do dia e modo vela. A hora local escolhe uma fase; cada fase muda só o "papel" que tinge
 * as gravuras e um quase nada do fundo (manhã mais fria, noite mais quente).
 */
export type DaylightPhase = "morning" | "day" | "evening" | "night";

export function daylightPhase(hour: number): DaylightPhase {
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 10 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "evening";
  return "night";
}

/** Cor que multiplica as gravuras e fundo do app, por fase. A fase "day" é o visual de sempre. */
export const DAYLIGHT: Record<DaylightPhase, { paper: string; bg: string; bgDeep: string }> = {
  morning: { paper: "#d2d3d0", bg: "#151515", bgDeep: "#111111" },
  day: { paper: "#d8cfbf", bg: "#161514", bgDeep: "#121110" },
  evening: { paper: "#dccaab", bg: "#171513", bgDeep: "#13110f" },
  night: { paper: "#dbc39d", bg: "#181512", bgDeep: "#13100d" },
};

/** Modo vela: texto em sépia claro e menos brilho nos contextos de leitura. */
export const CANDLE = { text: "#d4bf98", text2: "#a8946f", bg: "#141210" };

export type CandleMode = "off" | "night" | "always";

/** O modo vela "à noite" vale das 20h às 6h. */
export const candleActive = (mode: CandleMode, hour: number) => mode === "always" || (mode === "night" && (hour >= 20 || hour < 6));
