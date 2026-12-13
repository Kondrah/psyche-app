import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as fl from "../src/db/repositories/florilegium";
import { createItem } from "../src/db/repositories/items";
import { createRecord, setMeta } from "../src/db/repositories/knowledge";
import { excerptIn, pickForDay } from "../src/lib/florilegium";

beforeEach(async () => {
  await freshDb();
});

describe("florilégio", () => {
  it("escolha do dia é determinística e varia com a data", () => {
    const list = ["a", "b", "c", "d", "e", "f", "g"];
    expect(pickForDay(list, "2026-11-03")).toBe(pickForDay(list, "2026-11-03"));
    const week = new Set(Array.from({ length: 7 }, (_, i) => pickForDay(list, `2026-11-${String(i + 1).padStart(2, "0")}`)));
    expect(week.size).toBeGreaterThan(1);
    expect(pickForDay([], "2026-11-03")).toBeUndefined();
  });

  it("trecho precisa estar no texto (ignora Markdown, espaços e caixa)", () => {
    expect(excerptIn("A verdade  liberta", "Ele disse: **a verdade\nliberta**.")).toBe(true);
    expect(excerptIn("texto inventado", "outra coisa")).toBe(false);
    expect(excerptIn("   ", "qualquer")).toBe(false);
  });

  it("guarda trechos de páginas, recusa texto de fora e junta as citações do Conhecimento", async () => {
    const page = await createItem({ kind: "note", title: "Lectio", content: "Permanecei no meu amor.\n\nOutra linha." });
    await fl.addExcerpt(page.id, "Permanecei no meu amor.");
    await expect(fl.addExcerpt(page.id, "Um texto que não está na página")).rejects.toThrow(/não está/);
    await expect(fl.addExcerpt(page.id, "  ")).rejects.toThrow();

    const q = await createRecord("quote", { title: "Sobre o tempo" });
    await setMeta(q.id, { fields: { text: "O que é, pois, o tempo?", author: "Agostinho", work: "Confissões" } });

    const list = await fl.listFlorilegium();
    expect(list.map((x) => [x.kind, x.text, x.source])).toEqual([
      ["excerpt", "Permanecei no meu amor.", "Lectio"],
      ["quote", "O que é, pois, o tempo?", "Agostinho, Confissões"],
    ]);
    await fl.deleteExcerpt(list[0].key.slice(2));
    expect((await fl.listFlorilegium()).map((x) => x.kind)).toEqual(["quote"]);
  });
});
