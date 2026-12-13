import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AreaKey, DEFAULT_AREA_ORDER } from "../config/areas";
import { getSetting, setSetting } from "../db/repositories/settings";
import { CandleMode } from "../lib/daylight";
import { cleanColors, cleanSaved, CornerKey, CORNERS, FontKey, FONTS, SavedTheme, ThemeColors } from "../lib/theme";

export type HomeSectionId = "focus" | "today" | "deadlines" | "shortcuts" | "forum" | "recent" | "favorites";

export const HOME_SECTION_LABEL: Record<HomeSectionId, string> = {
  focus: "Foco principal",
  today: "Tarefas de hoje",
  deadlines: "Próximos prazos",
  shortcuts: "Atalhos de criação",
  forum: "O Fórum (áreas)",
  recent: "Recentes",
  favorites: "Favoritos",
};

export interface Prefs {
  workspaceName: string;
  workspaceIcon: string;
  homeQuote: string;
  homeQuoteIcon: string;
  homeCover: string | null;
  homeCoverPosition: number;
  forumTitle: string;
  areaOrder: AreaKey[];
  hiddenAreas: AreaKey[];
  areaCovers: Partial<Record<AreaKey, { cover: string; position: number }>>;
  homeSections: { id: HomeSectionId; visible: boolean }[];
  /** "auto": compacta em janelas com menos de 1400 px de largura, confortável nas maiores. */
  density: "auto" | "comfortable" | "compact";
  sidebarCollapsed: boolean;
  /** A cor de acento acompanha a cor litúrgica do dia (desligado por padrão). */
  liturgicalAccent: boolean;
  /** Tema: escuro (padrão) ou Pergaminho (claro, para ler de dia). */
  theme: "dark" | "parchment";
  /** Cores escolhidas pelo usuário por cima do tema (ver lib/theme.ts). */
  colors: ThemeColors;
  savedThemes: SavedTheme[];
  font: FontKey;
  corners: CornerKey;
  /** Variação sutil de calor nas capas e no fundo conforme a hora. */
  daylight: boolean;
  /** Modo vela nas páginas de leitura: desligado, à noite (20h–6h) ou sempre. */
  candle: CandleMode;
  /** Grupo "Ritmo" aberto na barra lateral. */
  ritmoOpen: boolean;
  /** Ficha de metadados aberta nas páginas de caderno. */
  noteMetaOpen: boolean;
  /** Marca que a troca do ícone padrão antigo (emoji) pela lâmpada já foi feita. */
  iconMigrated?: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  workspaceName: "Psyché",
  workspaceIcon: "logo:lamp",
  homeQuote: "Clique para escrever uma frase, citação ou lema pessoal.",
  homeQuoteIcon: "✝",
  homeCover: "builtin:inicio",
  homeCoverPosition: 42,
  forumTitle: "O Fórum",
  areaOrder: DEFAULT_AREA_ORDER,
  hiddenAreas: [],
  areaCovers: {},
  homeSections: [
    { id: "focus", visible: true },
    { id: "today", visible: true },
    { id: "deadlines", visible: true },
    { id: "forum", visible: true },
    { id: "shortcuts", visible: true },
    { id: "recent", visible: true },
    { id: "favorites", visible: true },
  ],
  density: "auto",
  sidebarCollapsed: false,
  liturgicalAccent: false,
  theme: "dark",
  colors: {},
  savedThemes: [],
  font: "padrao",
  corners: "discretos",
  daylight: true,
  candle: "off",
  ritmoOpen: false,
  noteMetaOpen: false,
};

const KEY = "app.prefs";

/** Mescla preferências salvas com os padrões, tolerando versões antigas/incompletas. */
export function normalizePrefs(saved: Partial<Prefs> | null): Prefs {
  const p = { ...DEFAULT_PREFS, ...(saved ?? {}) };
  // O emoji de coração em chamas era o ícone padrão até a v0.1; quem nunca o trocou passa para a
  // marca nova (lâmpada). Um emoji escolhido pelo usuário continua como está.
  if (p.workspaceIcon === "❤️‍🔥" && !saved?.iconMigrated) p.workspaceIcon = "logo:lamp";
  p.iconMigrated = true;
  // O título padrão antigo tinha um hífen à frente; um título escolhido pelo usuário fica como está.
  if (p.forumTitle === "- O Fórum") p.forumTitle = DEFAULT_PREFS.forumTitle;
  const order = (p.areaOrder ?? []).filter((k) => DEFAULT_AREA_ORDER.includes(k));
  for (const k of DEFAULT_AREA_ORDER) if (!order.includes(k)) order.push(k);
  const sections = (p.homeSections ?? []).filter((s) => s.id in HOME_SECTION_LABEL);
  for (const s of DEFAULT_PREFS.homeSections) if (!sections.some((x) => x.id === s.id)) sections.push(s);
  return {
    ...p,
    areaOrder: order,
    homeSections: sections,
    theme: p.theme === "parchment" ? "parchment" : "dark",
    colors: cleanColors(p.colors),
    savedThemes: cleanSaved(p.savedThemes),
    font: p.font in FONTS ? p.font : "padrao",
    corners: p.corners in CORNERS ? p.corners : "discretos",
  };
}

interface PrefsCtx {
  prefs: Prefs;
  update: (patch: Partial<Prefs>) => void;
}

const Ctx = createContext<PrefsCtx | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);

  useEffect(() => {
    // Se a leitura falhar, o app abre com os padrões (nunca fica em branco); nada é gravado por cima
    // até o usuário mudar alguma preferência.
    getSetting<Partial<Prefs> | null>(KEY, null).then(
      (p) => setPrefs(normalizePrefs(p)),
      (e) => {
        console.error("Preferências não carregadas; usando os padrões", e);
        setPrefs(normalizePrefs(null));
      },
    );
  }, []);

  // Grava fora do atualizador do estado (que o React pode executar mais de uma vez).
  const loaded = useRef(false);
  const dirty = useRef(false);
  useEffect(() => {
    if (!prefs) return;
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    if (!dirty.current) return;
    dirty.current = false;
    setSetting(KEY, prefs).catch((e) => console.error("Falha ao salvar preferências", e));
  }, [prefs]);

  useEffect(() => {
    if (!prefs) return;
    const root = document.documentElement;
    if (prefs.density !== "auto" || !window.matchMedia) {
      root.dataset.density = prefs.density === "auto" ? "comfortable" : prefs.density;
      return;
    }
    const mq = window.matchMedia("(max-width: 1400px)");
    const apply = () => (root.dataset.density = mq.matches ? "compact" : "comfortable");
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs?.density]);

  const update = useCallback((patch: Partial<Prefs>) => {
    dirty.current = true;
    setPrefs((prev) => ({ ...(prev ?? DEFAULT_PREFS), ...patch }));
  }, []);

  if (!prefs) return null;
  return <Ctx.Provider value={{ prefs, update }}>{children}</Ctx.Provider>;
}

export function usePrefs(): PrefsCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePrefs fora do PrefsProvider");
  return c;
}
