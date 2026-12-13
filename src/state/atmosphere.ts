import { useEffect, useRef, useState } from "react";
import { getRegion } from "../db/repositories/prayer";
import { accentVars, LITURGICAL_ACCENT, LITURGICAL_ACCENT_LIGHT } from "../lib/accent";
import { today } from "../lib/dates";
import { liturgicalDay } from "../lib/liturgy";
import { candleActive, DAYLIGHT, daylightPhase } from "../lib/daylight";
import { readable, resolveTheme, shapeVars } from "../lib/theme";
import { Prefs } from "./prefs";

/** Data local, reavaliada a cada minuto (para virar o dia e a hora sem recarregar). */
export function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const h = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(h);
  }, []);
  return now;
}

/**
 * Atmosfera do app: aplica no elemento raiz o que depende das preferências e do relógio
 * (tema e cores, acento litúrgico, luz do dia, modo vela). Tudo fica em variáveis CSS; desligar remove as variáveis e volta aos tokens.
 */
export function useAtmosphere(prefs: Prefs): void {
  const now = useClock();
  const date = today();
  const [region, setRegion] = useState<"brasil" | "geral">("brasil");
  useEffect(() => {
    getRegion().then(setRegion, () => undefined);
  }, [date]);

  const hour = now.getHours();
  const applied = useRef<string[]>([]);
  useEffect(() => {
    const root = document.documentElement;
    const { base, vars } = resolveTheme(prefs.theme, prefs.colors);
    if (base === "parchment") root.dataset.theme = "parchment";
    else delete root.dataset.theme;

    // Da camada mais geral para a mais específica: luz do dia, cores do usuário, cor litúrgica.
    const next: Record<string, string> = {};
    if (prefs.daylight) {
      const phase = daylightPhase(hour);
      const d = DAYLIGHT[phase];
      root.dataset.daylight = phase;
      // No Pergaminho e com fundo próprio, a luz do dia mexe só nas gravuras.
      if (base === "dark" && !prefs.colors.bg) {
        next["--c-bg"] = d.bg;
        next["--c-bg-deep"] = d.bgDeep;
      }
      next["--cover-paper"] = d.paper;
    } else delete root.dataset.daylight;

    Object.assign(next, vars, shapeVars(prefs.font, prefs.corners));

    if (prefs.liturgicalAccent) {
      const color = liturgicalDay(date, region).color;
      root.dataset.litColor = color;
      const hex = (base === "parchment" ? LITURGICAL_ACCENT_LIGHT : LITURGICAL_ACCENT)[color];
      const over = (bgs: (string | undefined)[]) => readable(hex, bgs.filter((v): v is string => !!v));
      Object.assign(next, accentVars(vars["--c-bg"] ? over([vars["--c-bg"], vars["--c-surface-3"]]) : hex));
      if (vars["--sb-bg"]) next["--sb-accent"] = over([vars["--sb-bg"]]);
    } else delete root.dataset.litColor;

    if (vars["--sb-bg"]) root.dataset.sidebar = "custom";
    else delete root.dataset.sidebar;
    for (const k of applied.current) if (!(k in next)) root.style.removeProperty(k);
    for (const [k, v] of Object.entries(next)) root.style.setProperty(k, v);
    applied.current = Object.keys(next);
  }, [prefs.theme, prefs.colors, prefs.font, prefs.corners, prefs.daylight, prefs.liturgicalAccent, date, region, hour]);

  useEffect(() => {
    const root = document.documentElement;
    if (candleActive(prefs.candle, hour)) root.dataset.candle = "on";
    else delete root.dataset.candle;
  }, [prefs.candle, hour]);
}
