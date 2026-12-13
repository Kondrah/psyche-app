import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { groupByWork, looksLikeKindle, parseKindleClippings, parsePlainHighlights } from "../src/lib/highlights";
import { importHighlights, listRecords } from "../src/db/repositories/knowledge";
import { listFlorilegium } from "../src/db/repositories/florilegium";
import { relatedTo } from "../src/db/repositories/relations";

const CLIPPINGS = `﻿Confissões (Santo Agostinho)
- Seu destaque na página 27 | posição 410-412 | Adicionado: domingo, 9 de novembro de 2026 21:14:03

Fizeste-nos para ti, e inquieto está o nosso coração enquanto não repousa em ti.
==========
Confissões (Santo Agostinho)
- Seu marcador na posição 500 | Adicionado: domingo, 9 de novembro de 2026 21:20:00


==========
Confissões (Santo Agostinho)
- Sua nota na posição 411 | Adicionado: domingo, 9 de novembro de 2026 21:15:00

lembrar disto na Lectio
==========
The Abolition of Man (C. S. Lewis)
- Your Highlight on page 12 | Location 150-151 | Added on Monday, 10 November 2026 08:00:00

We make men without chests
==========
The Abolition of Man (C. S. Lewis)
- Your Highlight on page 12 | Location 150-152 | Added on Monday, 10 November 2026 08:00:10

We make men without chests and expect of them virtue and enterprise.
==========
`;

describe("leitura dos destaques (P2-15)", () => {
  it("lê o My Clippings.txt em português e inglês, sem notas, marcadores nem versões menores", () => {
    expect(looksLikeKindle(CLIPPINGS)).toBe(true);
    const list = parseKindleClippings(CLIPPINGS);
    expect(list).toEqual([
      { work: "Confissões", author: "Santo Agostinho", text: "Fizeste-nos para ti, e inquieto está o nosso coração enquanto não repousa em ti.", locator: "p. 27" },
      { work: "The Abolition of Man", author: "C. S. Lewis", text: "We make men without chests and expect of them virtue and enterprise.", locator: "p. 12" },
    ]);
    expect(groupByWork(list).map((g) => g.work)).toEqual(["Confissões", "The Abolition of Man"]);
  });
  it("texto livre: um trecho por parágrafo, sem aspas", () => {
    expect(looksLikeKindle("um trecho\n\noutro")).toBe(false);
    expect(parsePlainHighlights("“Primeiro trecho.”\n\n> Segundo trecho\n\n", "Ortodoxia", "Chesterton").map((h) => h.text)).toEqual(["Primeiro trecho.", "Segundo trecho"]);
  });
});

describe("gravação dos destaques", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("cria a obra, as citações ligadas a ela, entra no Florilégio e não duplica ao reimportar", async () => {
    const list = parseKindleClippings(CLIPPINGS);
    expect(await importHighlights(list)).toEqual({ books: 2, quotes: 2, skipped: 0 });
    expect(await importHighlights(list)).toEqual({ books: 0, quotes: 0, skipped: 2 });
    const records = await listRecords();
    const book = records.find((r) => r.type === "book" && r.title === "Confissões")!;
    expect(book.meta.fields.author).toBe("Santo Agostinho");
    expect(book.meta.reading).toBe("read");
    const quotes = records.filter((r) => r.type === "quote");
    expect(quotes).toHaveLength(2);
    const q = quotes.find((r) => r.meta.fields.work === "Confissões")!;
    expect(q.meta.fields.locator).toBe("p. 27");
    expect((await relatedTo({ type: "item", id: q.id })).map((r) => r.ref.id)).toContain(book.id);
    expect((await listFlorilegium()).some((e) => e.text.startsWith("Fizeste-nos para ti"))).toBe(true);
  });
  it("usa o livro que já existe com o mesmo título (sem acento ou caixa)", async () => {
    await importHighlights([{ work: "Confissoes", author: "", text: "Tarde te amei", locator: "" }]);
    await importHighlights([{ work: "CONFISSÕES", author: "", text: "Outra frase", locator: "" }]);
    expect((await listRecords()).filter((r) => r.type === "book")).toHaveLength(1);
  });
});
