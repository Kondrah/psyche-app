/**
 * Desenho do terço: cada conta sabe em que passo do Rosário (content/rosary.ts) começa.
 * Pingente (de baixo para cima): cruz, Pai-Nosso, três Ave-Marias, Pai-Nosso da 1ª dezena,
 * medalha. Laço: 5 dezenas de 10 contas, com as contas grandes (Pai-Nosso) entre elas.
 */
export type BeadKind = "cross" | "large" | "small" | "medal";

export interface Bead {
  id: string;
  kind: BeadKind;
  x: number;
  y: number;
  /** Primeiro passo do Rosário que pertence a esta conta. */
  step: number;
  label: string;
}

const DECADE = 14; // anúncio, Pai-Nosso, 10 Ave-Marias, Glória, Ó meu Jesus
const decadeStart = (i: number) => 7 + i * DECADE;
const SALVE = decadeStart(5);

export const VIEW = { w: 200, h: 320 };
const CX = 100;
const CY = 112;
const R = 84;
const MEDAL_Y = CY + R;

export function rosaryBeads(): Bead[] {
  const beads: Bead[] = [];
  // Laço: 54 contas a partir da medalha, subindo pela direita.
  const loop: Omit<Bead, "x" | "y">[] = [];
  for (let d = 0; d < 5; d++) {
    if (d > 0) loop.push({ id: `L${d}`, kind: "large", step: decadeStart(d), label: `${d + 1}º mistério · Pai-Nosso` });
    for (let b = 1; b <= 10; b++) loop.push({ id: `D${d}-${b}`, kind: "small", step: decadeStart(d) + 1 + b, label: `${d + 1}ª dezena · Ave-Maria ${b}` });
  }
  const slots = loop.length + 1;
  loop.forEach((b, k) => {
    const a = Math.PI / 2 - ((k + 1) * 2 * Math.PI) / slots;
    beads.push({ ...b, x: round(CX + R * Math.cos(a)), y: round(CY + R * Math.sin(a)) });
  });
  beads.push({ id: "medal", kind: "medal", x: CX, y: MEDAL_Y, step: SALVE, label: "Salve-Rainha" });
  // Pingente, da medalha para baixo.
  const pendant: Omit<Bead, "x" | "y">[] = [
    { id: "L0", kind: "large", step: decadeStart(0), label: "1º mistério · Pai-Nosso" },
    { id: "A3", kind: "small", step: 5, label: "Ave-Maria (pela caridade)" },
    { id: "A2", kind: "small", step: 4, label: "Ave-Maria (pela esperança)" },
    { id: "A1", kind: "small", step: 3, label: "Ave-Maria (pela fé)" },
    { id: "P0", kind: "large", step: 2, label: "Pai-Nosso" },
    { id: "cross", kind: "cross", step: 0, label: "Sinal da Cruz e Creio" },
  ];
  pendant.forEach((b, k) => beads.push({ ...b, x: CX, y: MEDAL_Y + 20 + k * 16 + (b.kind === "cross" ? 8 : 0) }));
  return beads;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Conta atual: a última cuja etapa inicial já foi alcançada (Glória fica na 10ª conta). */
export function currentBead(beads: Bead[], step: number): Bead {
  return beads.reduce((best, b) => (b.step <= step && b.step >= best.step ? b : best), beads.find((b) => b.kind === "cross")!);
}
