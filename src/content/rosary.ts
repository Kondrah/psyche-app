/**
 * Sequência do Rosário (um terço), na forma mais comum no Brasil: sinal da cruz, Creio, Pai-Nosso,
 * três Ave-Marias e Glória; depois, para cada um dos cinco mistérios, o anúncio, um Pai-Nosso,
 * dez Ave-Marias, o Glória e a oração de Fátima; ao fim, a Salve-Rainha.
 */
import { MYSTERIES, MysterySet } from "../lib/liturgy";

export interface RosaryStep {
  /** Oração a exibir (chave da biblioteca) ou anúncio de mistério. */
  prayer: string | "mystery";
  label: string;
  /** Índice do mistério (0–4), quando a etapa pertence a uma dezena. */
  mystery: number | null;
  /** Conta da dezena (1–10) nas Ave-Marias. */
  bead: number | null;
}

export function rosarySteps(set: MysterySet): RosaryStep[] {
  const s: RosaryStep[] = [
    { prayer: "sinal-da-cruz", label: "Sinal da Cruz", mystery: null, bead: null },
    { prayer: "credo", label: "Creio", mystery: null, bead: null },
    { prayer: "pai-nosso", label: "Pai-Nosso", mystery: null, bead: null },
    { prayer: "ave-maria", label: "Ave-Maria (pela fé)", mystery: null, bead: 1 },
    { prayer: "ave-maria", label: "Ave-Maria (pela esperança)", mystery: null, bead: 2 },
    { prayer: "ave-maria", label: "Ave-Maria (pela caridade)", mystery: null, bead: 3 },
    { prayer: "gloria", label: "Glória ao Pai", mystery: null, bead: null },
  ];
  MYSTERIES[set].forEach((m, i) => {
    s.push({ prayer: "mystery", label: `${i + 1}º mistério: ${m.title}`, mystery: i, bead: null });
    s.push({ prayer: "pai-nosso", label: "Pai-Nosso", mystery: i, bead: null });
    for (let b = 1; b <= 10; b++) s.push({ prayer: "ave-maria", label: `Ave-Maria ${b}/10`, mystery: i, bead: b });
    s.push({ prayer: "gloria", label: "Glória ao Pai", mystery: i, bead: null });
    s.push({ prayer: "o-meu-jesus", label: "Ó meu Jesus", mystery: i, bead: null });
  });
  s.push({ prayer: "salve-rainha", label: "Salve-Rainha", mystery: null, bead: null });
  return s;
}
