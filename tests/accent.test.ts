import { describe, expect, it } from "vitest";
import { accentVars, contrastRatio, LITURGICAL_ACCENT } from "../src/lib/accent";
import { liturgicalDay } from "../src/lib/liturgy";

describe("acento litúrgico", () => {
  it("toda cor passa do AA (4,5:1) sobre #191919 e sobre as superfícies do app", () => {
    for (const [name, hex] of Object.entries(LITURGICAL_ACCENT)) {
      for (const bg of ["#191919", "#161514", "#1e1d1b", "#24221f"]) {
        expect(contrastRatio(hex, bg), `${name} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      // Texto escuro sobre o acento (botão primário).
      expect(contrastRatio("#141210", hex)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("razão de contraste confere com valores conhecidos", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });

  it("segue a cor do dia: rosa em Gaudete e Laetare, roxo no Advento, verde no Tempo Comum", () => {
    expect(liturgicalDay("2026-12-13").color).toBe("rosa"); // 3º domingo do Advento
    expect(liturgicalDay("2026-03-15").color).toBe("rosa"); // 4º domingo da Quaresma
    expect(liturgicalDay("2026-12-01").color).toBe("roxo");
    expect(liturgicalDay("2026-11-03").color).toBe("verde");
    expect(accentVars("#86a873")["--c-accent-soft"]).toBe("rgba(134, 168, 115, 0.13)");
  });
});
