import { describe, expect, it } from "vitest";
import { currentBead, rosaryBeads } from "../src/lib/rosaryBeads";
import { rosarySteps } from "../src/content/rosary";

describe("terço desenhado", () => {
  const beads = rosaryBeads();
  const steps = rosarySteps("gozosos");

  it("tem 59 contas, uma cruz e uma medalha", () => {
    expect(beads.filter((b) => b.kind === "small")).toHaveLength(53);
    expect(beads.filter((b) => b.kind === "large")).toHaveLength(6);
    expect(beads.filter((b) => b.kind === "cross")).toHaveLength(1);
    expect(beads.filter((b) => b.kind === "medal")).toHaveLength(1);
  });

  it("cada conta aponta para o passo certo do Rosário", () => {
    for (const b of beads) {
      const s = steps[b.step];
      if (b.kind === "small") expect(s.prayer).toBe("ave-maria");
      if (b.kind === "large") expect(s.prayer).toBe(b.id === "P0" ? "pai-nosso" : "mystery");
    }
    expect(steps[beads.find((b) => b.id === "medal")!.step].prayer).toBe("salve-rainha");
  });

  it("acende a conta do passo atual; o Glória fica na 10ª conta da dezena", () => {
    expect(currentBead(beads, 1).id).toBe("cross");
    expect(currentBead(beads, 4).id).toBe("A2");
    const gloria = steps.findIndex((s, i) => i > 7 && s.prayer === "gloria" && s.mystery === 2);
    expect(currentBead(beads, gloria).id).toBe("D2-10");
    expect(currentBead(beads, steps.length - 1).id).toBe("medal");
  });

  it("todas as contas cabem no desenho", () => {
    for (const b of beads) {
      expect(b.x).toBeGreaterThan(0);
      expect(b.x).toBeLessThan(200);
      expect(b.y).toBeGreaterThan(0);
      expect(b.y).toBeLessThan(320);
    }
  });
});
