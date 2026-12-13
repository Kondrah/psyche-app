import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatDeadline } from "../src/lib/dates";

describe("rótulo de prazo", () => {
  it("mostra todos os meses por extenso curto, inclusive dezembro", () => {
    const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    months.forEach((m, i) => {
      expect(formatDeadline(`2026-${String(i + 1).padStart(2, "0")}-14T23:59`)).toBe(`14 ${m} · 23:59`);
    });
  });
});

describe("codificação dos fontes", () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

  it("nenhum arquivo em src/ tem texto em UTF-8 duplicado", () => {
    // "Ã£", "Ã©", "â€¦" etc.: bytes de UTF-8 relidos como Windows-1252.
    const broken = /Ã[\u0080-¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]|â€|â†/;
    const bad = walk("src").filter((f) => /\.(tsx?|css)$/.test(f) && broken.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
