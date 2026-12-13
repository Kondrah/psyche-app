import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { parseBibleRef } from "../src/lib/lectio";
import { lectioPages, saveLectio } from "../src/db/repositories/links";
import { getItem } from "../src/db/repositories/items";

describe("referências bíblicas", () => {
  it("livro e capítulo, com livros numerados", () => {
    expect(parseBibleRef("Lc 14,15-24")).toMatchObject({ book: "Lc", chapter: 14 });
    expect(parseBibleRef("1Cor 13")).toMatchObject({ book: "1Cor", chapter: 13 });
    expect(parseBibleRef("1 Jo 4,8")).toMatchObject({ book: "1Jo", chapter: 4 });
    expect(parseBibleRef("Sl 23(22),1-6")).toBeNull(); // formato que não reconhecemos fica "sem livro", não errado
    expect(parseBibleRef("texto qualquer")).toBeNull();
  });
});

describe("lectio → anotação", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("salva no caderno Lectio divina com o texto colado, só as partes escritas, e entra na concordância", async () => {
    const id = await saveLectio({ reference: "Lc 14,15-24", text: "linha um\nlinha dois", meditatio: "o banquete", oratio: "", actio: "" }, "2026-11-03");
    const page = (await getItem(id))!;
    expect(page.title).toMatch(/^Lc 14,15-24 · /);
    expect(page.content).toMatch(/> linha um\n> linha dois/);
    expect(page.content).toMatch(/## Meditatio\n\no banquete/);
    expect(page.content).not.toMatch(/Oratio/);
    expect((await lectioPages()).map((p) => p.reference)).toEqual(["Lc 14,15-24"]);
    await expect(saveLectio({ reference: " ", text: "", meditatio: "", oratio: "", actio: "" }, "2026-11-03")).rejects.toThrow(/referência/);
  });
});
