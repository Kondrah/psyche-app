import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, LITURGICAL_ACCENT_LIGHT } from "../src/lib/accent";

/** Lê as variáveis de um bloco de tokens.css (para validar o contraste do tema de verdade). */
function block(selector: string): Record<string, string> {
  const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

describe("tema Pergaminho", () => {
  const t = block(':root[data-theme="parchment"]');

  it("define as cores principais", () => {
    for (const k of ["--c-bg", "--c-surface", "--c-text", "--c-text-2", "--c-text-3", "--c-accent"]) expect(t[k], k).toMatch(/^#/);
  });

  it("texto e tons passam do AA sobre o papel e as superfícies", () => {
    for (const bg of [t["--c-bg"], t["--c-surface"], t["--c-surface-2"], t["--c-surface-3"]]) {
      for (const k of ["--c-text", "--c-text-2", "--c-text-3", "--c-accent", "--c-danger", "--c-warn-text", "--c-danger-text", "--c-ok-text", "--c-amber-text"]) {
        expect(contrastRatio(t[k], bg), `${k} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio(t["--c-text"], t["--c-bg"])).toBeGreaterThanOrEqual(7);
  });

  it("o acento litúrgico claro também é AA sobre o papel", () => {
    for (const hex of Object.values(LITURGICAL_ACCENT_LIGHT)) {
      expect(contrastRatio(hex, t["--c-bg"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hex, t["--c-surface-3"])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("o tema escuro continua o padrão (tokens de :root)", () => {
    expect(block(":root")["--c-bg"]).toBe("#161514");
  });
});
