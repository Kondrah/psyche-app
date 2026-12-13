/**
 * Cores personalizadas. O usuário escolhe poucas cores (fundo, texto, destaque…) e daqui saem as
 * demais variáveis: superfícies, linhas, textos secundários e tons de estado. Toda cor de texto é
 * ajustada até passar do nível AA (4,5:1), para nenhuma combinação deixar o app ilegível.
 * Sem cores personalizadas nada é aplicado e valem os tokens de `styles/tokens.css`.
 */
import { accentVars, contrastRatio } from "./accent";

export const COLOR_KEYS = ["bg", "sidebar", "text", "accent", "danger", "ok", "cover"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export type ThemeColors = Partial<Record<ColorKey, string>>;
export type ThemeBase = "dark" | "parchment";

export const COLOR_LABEL: Record<ColorKey, string> = {
  bg: "Fundo",
  sidebar: "Barra lateral",
  text: "Texto",
  accent: "Destaque",
  danger: "Alertas e atrasos",
  ok: "Concluído e ganhos",
  cover: "Tom das gravuras",
};

/** Os mesmos valores de tokens.css (conferidos em tests/theme.test.ts). */
export const BASE: Record<ThemeBase, Record<ColorKey, string> & { surface: string; warnText: string; amberText: string; prio1: string; prio2: string }> = {
  dark: { bg: "#161514", sidebar: "#1e1d1b", text: "#ece6da", accent: "#c9a24a", danger: "#c7705f", ok: "#8fa883", cover: "#d8cfbf", surface: "#1e1d1b", warnText: "#e6cf9f", amberText: "#d9b47a", prio1: "#7f8c97", prio2: "#b8a06a" },
  parchment: { bg: "#f1e9d8", sidebar: "#f6f0e3", text: "#33261a", accent: "#79581a", danger: "#a03e2a", ok: "#4c6c43", cover: "#d8cfbf", surface: "#f6f0e3", warnText: "#7a5810", amberText: "#7d5617", prio1: "#5d6a74", prio2: "#79581a" },
};

export interface ThemePreset {
  id: string;
  name: string;
  theme: ThemeBase;
  colors: ThemeColors;
}

export const PRESETS: ThemePreset[] = [
  { id: "carvao", name: "Carvão", theme: "dark", colors: {} },
  { id: "pergaminho", name: "Pergaminho", theme: "parchment", colors: {} },
  { id: "noite", name: "Meia-noite", theme: "dark", colors: { bg: "#10151f", sidebar: "#151c29", text: "#dfe6f0", accent: "#7fa8d9", cover: "#c3cddb" } },
  { id: "bosque", name: "Bosque", theme: "dark", colors: { bg: "#111813", sidebar: "#17201a", text: "#e0e8dc", accent: "#8fb573", cover: "#c9d2bd" } },
  { id: "vinho", name: "Vinho", theme: "dark", colors: { bg: "#1b1114", sidebar: "#23171b", text: "#f0e0e0", accent: "#d98a92", cover: "#dcc3bf" } },
  { id: "ametista", name: "Ametista", theme: "dark", colors: { bg: "#16131d", sidebar: "#1d1927", text: "#e8e2f0", accent: "#ab93d6", cover: "#cfc6dc" } },
  { id: "preto", name: "Preto puro", theme: "dark", colors: { bg: "#000000", sidebar: "#0a0a0a", text: "#e6e6e6", accent: "#c9a24a", cover: "#cfcfcf" } },
  { id: "neve", name: "Neve", theme: "parchment", colors: { bg: "#fafafa", sidebar: "#f1f2f4", text: "#1f2328", accent: "#2f5f98", cover: "#e6e8ec" } },
  { id: "salvia", name: "Sálvia", theme: "parchment", colors: { bg: "#eef2ea", sidebar: "#e4ebde", text: "#23302a", accent: "#3f6b4a", cover: "#d6dfcc" } },
  { id: "rosa", name: "Rosa antigo", theme: "parchment", colors: { bg: "#f6ebe9", sidebar: "#f0e0de", text: "#3a2427", accent: "#93445a", cover: "#e6d2cd" } },
];

export interface SavedTheme extends ThemePreset {}

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

/** Só cores conhecidas e no formato #rrggbb: estes valores viram CSS. */
export function cleanColors(v: unknown): ThemeColors {
  const out: ThemeColors = {};
  if (v && typeof v === "object") for (const k of COLOR_KEYS) if (isHex((v as ThemeColors)[k])) out[k] = (v as ThemeColors)[k]!.toLowerCase();
  return out;
}

export function cleanSaved(v: unknown): SavedTheme[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((t) => t && typeof t.id === "string" && typeof t.name === "string" && t.name.trim())
    .slice(0, 40)
    .map((t) => ({ id: t.id, name: t.name.trim().slice(0, 40), theme: t.theme === "parchment" ? "parchment" : "dark", colors: cleanColors(t.colors) }));
}

const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const channels = (hex: string) => parse(hex).join(", ");

/** Mistura linear: 0 = a, 1 = b. */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [parse(a), parse(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** Fundo claro é aquele em que o preto se lê melhor que o branco. */
export const isLight = (hex: string) => contrastRatio("#000000", hex) > contrastRatio("#ffffff", hex);

const worst = (color: string, bgs: string[]) => Math.min(...bgs.map((b) => contrastRatio(color, b)));

/** Aproxima a cor do preto ou do branco até ter o contraste pedido sobre todos os fundos. */
export function readable(color: string, bgs: string[], min = 4.5): string {
  if (worst(color, bgs) >= min) return color;
  const ink = worst("#000000", bgs) > worst("#ffffff", bgs) ? "#000000" : "#ffffff";
  for (let t = 0.04; t < 1; t += 0.04) {
    const c = mix(color, ink, t);
    if (worst(c, bgs) >= min) return c;
  }
  return ink;
}

interface Surfaces {
  bg: string;
  deep: string;
  surface: string;
  surface2: string;
  surface3: string;
}

/** Superfícies a partir do fundo. Um fundo de tom médio é levado para o lado dele até dar leitura. */
function surfaces(color: string): Surfaces {
  const light = isLight(color);
  const ink = light ? "#000000" : "#ffffff";
  const paper = light ? "#ffffff" : "#000000";
  const make = (bg: string): Surfaces =>
    light
      ? { bg, deep: mix(bg, ink, 0.045), surface: mix(bg, paper, 0.4), surface2: mix(bg, ink, 0.03), surface3: mix(bg, ink, 0.07) }
      : { bg, deep: mix(bg, paper, 0.2), surface: mix(bg, ink, 0.035), surface2: mix(bg, ink, 0.06), surface3: mix(bg, ink, 0.1) };
  for (let t = 0; t < 1; t += 0.04) {
    const s = make(t === 0 ? color : mix(color, paper, t));
    if (worst(ink, Object.values(s)) >= 7) return s;
  }
  return make(paper);
}

export interface ResolvedTheme {
  /** Claro ou escuro, conforme o fundo (decide data-theme e o que depende dele). */
  base: ThemeBase;
  /** Variáveis CSS a aplicar; vazio quando não há personalização. */
  vars: Record<string, string>;
  /** A cor de fato usada para cada escolha (após o ajuste de leitura). */
  used: Record<ColorKey, string>;
}

export function resolveTheme(theme: ThemeBase, colors: ThemeColors): ResolvedTheme {
  const base: ThemeBase = colors.bg ? (isLight(colors.bg) ? "parchment" : "dark") : theme;
  const b = BASE[base];
  const used: Record<ColorKey, string> = { ...b, ...colors };
  const vars: Record<string, string> = {};

  // Sem fundo próprio, os fundos são os do tema; ainda assim servem de referência para o contraste.
  const s: Surfaces = colors.bg
    ? surfaces(colors.bg)
    : base === "dark"
      ? { bg: b.bg, deep: "#121110", surface: "#1e1d1b", surface2: "#24221f", surface3: "#2c2a26" }
      : { bg: b.bg, deep: "#e9dfca", surface: "#f6f0e3", surface2: "#ece3d0", surface3: "#e3d8c2" };
  const all = Object.values(s);
  used.bg = s.bg;
  if (!colors.sidebar) used.sidebar = s.surface;

  if (colors.bg || colors.text) {
    used.text = readable(used.text, all, 7);
    vars["--c-text"] = used.text;
    vars["--c-text-2"] = readable(mix(used.text, s.bg, 0.3), all);
    vars["--c-text-3"] = readable(mix(used.text, s.bg, 0.4), all);
  }
  if (colors.bg) {
    const ink = base === "dark" ? "#ffffff" : used.text;
    Object.assign(vars, {
      "--c-bg": s.bg,
      "--c-bg-deep": s.deep,
      "--c-surface": s.surface,
      "--c-surface-2": s.surface2,
      "--c-surface-3": s.surface3,
      "--c-surface-hover": `rgba(${channels(ink)}, 0.05)`,
      "--c-surface-active": `rgba(${channels(ink)}, 0.085)`,
      "--c-border": mix(s.bg, used.text, 0.12),
      "--c-border-strong": mix(s.bg, used.text, 0.22),
      "--c-border-dashed": `rgba(${channels(ink)}, 0.18)`,
      "--c-veil": channels(ink),
      "--c-warn-text": readable(b.warnText, all),
      "--c-amber-text": readable(b.amberText, all),
      "--c-prio-1": readable(b.prio1, all, 3),
      "--c-prio-2": readable(b.prio2, all, 3),
    });
  }
  if (colors.bg || colors.accent) {
    used.accent = readable(used.accent, all);
    Object.assign(vars, accentVars(used.accent));
    vars["--c-text-inverse"] = contrastRatio("#141210", used.accent) >= contrastRatio("#ffffff", used.accent) ? "#141210" : "#ffffff";
    if (colors.accent) {
      vars["--viz-out"] = used.accent;
      // Texto do botão principal: o destaque puxado para a tinta.
      vars["--c-warn-text"] = readable(mix(used.accent, base === "dark" ? "#ffffff" : "#000000", 0.25), all);
    }
  }
  if (colors.bg || colors.danger) {
    used.danger = readable(used.danger, all, colors.danger ? 4.5 : 3);
    vars["--c-danger"] = used.danger;
    vars["--c-danger-soft"] = `rgba(${channels(used.danger)}, 0.12)`;
    vars["--c-danger-text"] = readable(used.danger, all);
    vars["--c-prio-3"] = used.danger;
  }
  if (colors.bg || colors.ok) {
    used.ok = readable(used.ok, all, colors.ok ? 4.5 : 3);
    vars["--c-ok"] = used.ok;
    vars["--c-ok-text"] = readable(used.ok, all);
    if (colors.ok) vars["--viz-in"] = used.ok;
  }
  if (colors.sidebar) {
    // A barra pode ter outra claridade: os textos dela são calculados sobre o próprio fundo.
    const sb = surfaces(colors.sidebar);
    const bgs = [sb.bg, sb.surface, sb.surface2, sb.surface3];
    used.sidebar = sb.bg;
    const text = readable(used.text, bgs, 7);
    const ink = isLight(sb.bg) ? text : "#ffffff";
    Object.assign(vars, {
      "--sb-bg": sb.bg,
      "--sb-text": text,
      "--sb-text-2": readable(mix(text, sb.bg, 0.3), bgs),
      "--sb-text-3": readable(mix(text, sb.bg, 0.4), bgs),
      "--sb-accent": readable(used.accent, bgs),
      "--sb-hover": `rgba(${channels(ink)}, 0.05)`,
      "--sb-active": `rgba(${channels(ink)}, 0.085)`,
      "--sb-border": mix(sb.bg, text, 0.12),
    });
  }
  if (colors.cover) vars["--cover-paper"] = colors.cover;
  return { base, vars, used };
}

/* ───────────── Letra e cantos ───────────── */

export const FONTS = {
  padrao: { label: "Inter (padrão)", css: null },
  sistema: { label: "Do Windows", css: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  serifada: { label: "Serifada", css: '"EB Garamond Variable", Georgia, serif' },
  mono: { label: "Máquina", css: '"JetBrains Mono Variable", Consolas, monospace' },
} as const;
export type FontKey = keyof typeof FONTS;

export const CORNERS = {
  retos: { label: "Retos", r: [0, 0, 0, 0] },
  discretos: { label: "Discretos", r: null },
  redondos: { label: "Redondos", r: [5, 8, 11, 15] },
} as const;
export type CornerKey = keyof typeof CORNERS;

export function shapeVars(font: FontKey, corners: CornerKey): Record<string, string> {
  const out: Record<string, string> = {};
  const css = FONTS[font]?.css;
  if (css) out["--font-sans"] = css;
  const r = CORNERS[corners]?.r;
  if (r) ["xs", "sm", "md", "lg"].forEach((k, i) => (out[`--r-${k}`] = `${r[i]}px`));
  return out;
}

/** O tema atual é igual a este? */
export const sameTheme = (a: { theme: ThemeBase; colors: ThemeColors }, b: { theme: ThemeBase; colors: ThemeColors }) =>
  (a.colors.bg ? true : a.theme === b.theme) && COLOR_KEYS.every((k) => (a.colors[k] ?? "") === (b.colors[k] ?? ""));
