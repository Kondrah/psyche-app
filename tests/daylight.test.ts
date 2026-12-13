import { describe, expect, it } from "vitest";
import { CANDLE, candleActive, DAYLIGHT, daylightPhase } from "../src/lib/daylight";
import { contrastRatio } from "../src/lib/accent";

describe("luz do dia e modo vela", () => {
  it("fases pela hora local", () => {
    expect([4, 5, 9, 10, 16, 17, 19, 20, 23, 0].map(daylightPhase)).toEqual([
      "night", "morning", "morning", "day", "day", "evening", "evening", "night", "night", "night",
    ]);
  });

  it("vela à noite só entre 20h e 6h; sempre e desligado não dependem da hora", () => {
    expect(candleActive("night", 21)).toBe(true);
    expect(candleActive("night", 5)).toBe(true);
    expect(candleActive("night", 12)).toBe(false);
    expect(candleActive("always", 12)).toBe(true);
    expect(candleActive("off", 22)).toBe(false);
  });

  it("o texto continua legível (AA) em todas as fases e no modo vela", () => {
    for (const p of Object.values(DAYLIGHT)) {
      expect(contrastRatio("#ece6da", p.bg)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio("#8a8378", p.bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(CANDLE.text, CANDLE.bg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(CANDLE.text2, CANDLE.bg)).toBeGreaterThanOrEqual(4.5);
  });
});
