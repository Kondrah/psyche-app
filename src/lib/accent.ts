/**
 * Acento litúrgico opcional: a cor de destaque acompanha a cor do dia (já calculada em
 * `liturgy.ts`). Branco usa o dourado de sempre. Todas as cores passam do nível AA (4,5:1)
 * sobre os fundos escuros do app — ver `tests/accent.test.ts`.
 */
import { LitColor } from "./liturgy";

export const LITURGICAL_ACCENT: Record<LitColor, string> = {
  branco: "#c9a24a",
  verde: "#86a873",
  roxo: "#a990c8",
  vermelho: "#d9806f",
  rosa: "#d993a8",
};

/** As mesmas cores, escurecidas para o tema claro (Pergaminho), também AA sobre o papel. */
export const LITURGICAL_ACCENT_LIGHT: Record<LitColor, string> = {
  branco: "#79581a",
  verde: "#3c6732",
  roxo: "#66468f",
  vermelho: "#a03e2a",
  rosa: "#92435c",
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Variáveis CSS do acento para uma cor (sólida, fundo suave e linha). */
export function accentVars(hex: string): Record<string, string> {
  const [r, g, b] = rgb(hex);
  return {
    "--c-accent": hex,
    "--c-focus": hex,
    "--c-accent-soft": `rgba(${r}, ${g}, ${b}, 0.13)`,
    "--c-accent-line": `rgba(${r}, ${g}, ${b}, 0.42)`,
  };
}

/** Luminância relativa e razão de contraste da WCAG 2. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
