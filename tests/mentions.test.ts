import { describe, expect, it } from "vitest";
import { unlinkedMentions } from "../src/lib/mentions";

const C = [
  { id: "a", title: "Ética a Nicômaco" },
  { id: "b", title: "Ética" },
  { id: "c", title: "Lógica" },
  { id: "d", title: "Fé" },
  { id: "e", title: "Tomás de Aquino" },
  { id: "f", title: "Arte" },
];

describe("menções não ligadas", () => {
  it("palavra inteira, sem acentos nem caixa; títulos curtos e já ligados ficam de fora", () => {
    const text = "Relendo a etica a nicomaco com Tomás  de Aquino. A fé e a artesania. Ver [Lógica](#/item/x).";
    expect(unlinkedMentions(text, C, new Set(["b"])).map((c) => c.id)).toEqual(["a", "e"]);
  });

  it("o próprio item e os já relacionados não aparecem", () => {
    expect(unlinkedMentions("Ética e Lógica", C, new Set(["b", "c"]))).toEqual([]);
  });
});
