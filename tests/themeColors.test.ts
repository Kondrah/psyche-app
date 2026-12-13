import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/lib/accent";
import { BASE, cleanColors, cleanSaved, PRESETS, resolveTheme, sameTheme, shapeVars } from "../src/lib/theme";
import { normalizePrefs } from "../src/state/prefs";

const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
const token = (selector: string, k: string) => {
  const start = css.indexOf(`${selector} {`);
  return css.slice(start, css.indexOf("\n}", start)).match(new RegExp(`${k}:\\s*(#[0-9a-f]{6})`, "i"))![1];
};

/** Todo texto da paleta sobre todos os fundos dela. */
function checkReadable(name: string, vars: Record<string, string>) {
  const bgs = ["--c-bg", "--c-bg-deep", "--c-surface", "--c-surface-2", "--c-surface-3"].map((k) => vars[k]);
  for (const bg of bgs)
    for (const k of ["--c-text", "--c-text-2", "--c-text-3", "--c-accent", "--c-warn-text", "--c-amber-text", "--c-danger-text", "--c-ok-text"])
      expect(contrastRatio(vars[k], bg), `${name}: ${k} ${vars[k]} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(vars["--c-text-inverse"], vars["--c-accent"]), `${name}: texto sobre o destaque`).toBeGreaterThanOrEqual(4.5);
  if (vars["--sb-bg"]) for (const k of ["--sb-text", "--sb-text-2", "--sb-text-3", "--sb-accent"]) expect(contrastRatio(vars[k], vars["--sb-bg"]), `${name}: ${k}`).toBeGreaterThanOrEqual(4.5);
}

describe("cores personalizadas", () => {
  it("sem personalização não muda nada: valem os tokens", () => {
    expect(resolveTheme("dark", {})).toMatchObject({ base: "dark", vars: {} });
    expect(resolveTheme("parchment", {})).toMatchObject({ base: "parchment", vars: {} });
  });

  it("a referência de cores é a mesma de tokens.css", () => {
    for (const [base, sel] of [["dark", ":root"], ["parchment", ':root[data-theme="parchment"]']] as const)
      for (const [k, v] of [["bg", "--c-bg"], ["text", "--c-text"], ["accent", "--c-accent"], ["danger", "--c-danger"], ["ok", "--c-ok"], ["surface", "--c-surface"], ["warnText", "--c-warn-text"], ["amberText", "--c-amber-text"], ["prio1", "--c-prio-1"], ["prio2", "--c-prio-2"]] as const)
        expect(BASE[base][k], `${base} ${v}`).toBe(token(sel, v));
  });

  it("todos os temas prontos são legíveis e mantêm o fundo escolhido", () => {
    for (const p of PRESETS) {
      const r = resolveTheme(p.theme, p.colors);
      expect(r.base, p.name).toBe(p.theme);
      if (p.colors.bg) {
        expect(r.used.bg, p.name).toBe(p.colors.bg);
        checkReadable(p.name, r.vars);
      }
    }
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  });

  it("qualquer combinação continua legível, até texto igual ao fundo", () => {
    const list = ["#000000", "#ffffff", "#808080", "#767676", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#7f3fbf", "#123456", "#c0a080"];
    for (const bg of list)
      for (const other of list) {
        const r = resolveTheme("dark", { bg, text: other, accent: other, danger: other, ok: other, sidebar: other });
        checkReadable(`${bg}/${other}`, r.vars);
      }
  });

  it("texto ou destaque ilegível sobre o tema padrão é ajustado", () => {
    const r = resolveTheme("dark", { text: "#161514", accent: "#161514" });
    for (const k of ["--c-text", "--c-accent"]) expect(contrastRatio(r.vars[k], "#2c2a26")).toBeGreaterThanOrEqual(4.5);
    expect(r.used.text).not.toBe("#161514");
  });

  it("o fundo decide se o tema é claro", () => {
    expect(resolveTheme("dark", { bg: "#fafafa" }).base).toBe("parchment");
    expect(resolveTheme("parchment", { bg: "#101010" }).base).toBe("dark");
  });

  it("o que vem salvo é validado antes de virar CSS", () => {
    expect(cleanColors({ bg: "#ABCDEF", text: "red; } body { display:none", foo: "#000000", accent: 3 })).toEqual({ bg: "#abcdef" });
    expect(cleanColors(null)).toEqual({});
    expect(cleanSaved([{ id: "1", name: " Meu ", theme: "x", colors: { bg: "url(x)" } }, { id: 2 }, null])).toEqual([{ id: "1", name: "Meu", theme: "dark", colors: {} }]);
    const p = normalizePrefs({ theme: "parchment", colors: { bg: "x" }, font: "nada", corners: "x" } as never);
    expect(p).toMatchObject({ theme: "parchment", colors: {}, font: "padrao", corners: "discretos", savedThemes: [] });
  });

  it("reconhece o tema em uso e só aplica letra e cantos quando mudam", () => {
    expect(sameTheme(PRESETS[0], { theme: "dark", colors: {} })).toBe(true);
    expect(sameTheme(PRESETS[0], PRESETS[1])).toBe(false);
    expect(shapeVars("padrao", "discretos")).toEqual({});
    expect(shapeVars("serifada", "retos")).toMatchObject({ "--r-md": "0px" });
  });
});
