import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as kn from "../src/db/repositories/knowledge";
import { linkEntities } from "../src/db/repositories/relations";
import { createItem, deleteItem } from "../src/db/repositories/items";
import { searchAll } from "../src/db/repositories/search";

beforeEach(async () => {
  await freshDb();
});

describe("áreas", () => {
  it("a biblioteca nasce com as sete artes liberais, sem duplicar Música e sem registros", async () => {
    const areas = await kn.listAreas();
    expect(areas.filter((a) => a.group === "trivium").map((a) => a.name)).toEqual(["Gramática", "Retórica", "Dialética"]);
    expect(areas.filter((a) => a.group === "quadrivium").map((a) => a.name).sort()).toEqual(["Aritmética", "Astronomia", "Geometria", "Música"]);
    expect(areas.filter((a) => a.name === "Música")).toHaveLength(1);
    expect(await kn.listRecords()).toHaveLength(0);
  });
  it("subáreas herdam o grupo, impedem ciclos e sobem um nível ao excluir a mãe", async () => {
    const dial = (await kn.listAreas()).find((a) => a.name === "Dialética")!;
    const sub = await kn.createArea("Silogística", null, dial.id);
    const subsub = await kn.createArea("Modos válidos", null, sub);
    expect((await kn.listAreas()).find((a) => a.id === sub)!.group).toBe("trivium");
    await expect(kn.moveArea(dial.id, subsub)).rejects.toThrow(/dentro dela mesma/);
    await kn.deleteArea(sub);
    expect((await kn.listAreas()).find((a) => a.id === subsub)!.parentId).toBe(dial.id);
  });
  it("áreas sugeridas são opcionais e não duplicam", async () => {
    expect(await kn.addSuggestedAreas(["Teologia", "Filosofia", "Teologia"])).toBe(1); // Filosofia já existe
    await expect(kn.createArea("teologia")).rejects.toThrow(/Já existe/);
  });
});

describe("grupos e áreas editáveis", () => {
  it("Trivium e Quadrivium são grupos comuns: renomear, reordenar e criar outros", async () => {
    expect((await kn.listAreaGroups()).map((g) => g.name)).toEqual(["Trivium", "Quadrivium"]);
    await kn.updateAreaGroup("trivium", { name: "Artes da palavra", note: "" });
    const exatas = await kn.createAreaGroup("Exatas");
    await kn.moveAreaGroup(exatas, -1);
    expect((await kn.listAreaGroups()).map((g) => g.name)).toEqual(["Artes da palavra", "Exatas", "Quadrivium"]);
    const cc = await kn.createArea("Ciência da computação", exatas);
    expect((await kn.listAreas()).find((a) => a.id === cc)!.group).toBe(exatas);
  });

  it("apagar o grupo mantém as áreas em Outras áreas, ou apaga junto sem apagar registros", async () => {
    const book = await kn.createRecord("book", { title: "Elementos", areaId: (await kn.listAreas()).find((a) => a.name === "Geometria")!.id });
    await kn.deleteAreaGroup("trivium");
    const after = await kn.listAreas();
    expect(after.filter((a) => ["Gramática", "Retórica", "Dialética"].includes(a.name)).every((a) => a.group === null)).toBe(true);
    await kn.deleteAreaGroup("quadrivium", { withAreas: true });
    expect((await kn.listAreas()).map((a) => a.name).filter((n) => ["Aritmética", "Geometria", "Música", "Astronomia"].includes(n))).toEqual([]);
    expect(await kn.listAreaGroups()).toHaveLength(0);
    const [r] = await kn.listRecords();
    expect([r.id, r.categoryId]).toEqual([book.id, null]);
  });

  it("mudar de grupo leva as subáreas; reordenar troca com a vizinha; excluir com subáreas", async () => {
    const dial = (await kn.listAreas()).find((a) => a.name === "Dialética")!;
    const sub = await kn.createArea("Silogística", null, dial.id);
    await kn.setAreaGroup(dial.id, "quadrivium");
    let areas = await kn.listAreas();
    expect(areas.find((a) => a.id === sub)!.group).toBe("quadrivium");
    await kn.moveArea(sub, null);
    expect((await kn.listAreas()).find((a) => a.id === sub)).toMatchObject({ parentId: null, group: "quadrivium" });
    await kn.moveArea(sub, dial.id);
    const triv = () => kn.listAreas().then((l) => l.filter((a) => a.group === "trivium" && !a.parentId).map((a) => a.name));
    expect(await triv()).toEqual(["Gramática", "Retórica"]);
    const ret = (await kn.listAreas()).find((a) => a.name === "Retórica")!;
    await kn.reorderArea(ret.id, -1);
    expect(await triv()).toEqual(["Retórica", "Gramática"]);
    await kn.renameArea(ret.id, "Oratória");
    await expect(kn.renameArea(ret.id, "gramática")).rejects.toThrow(/Já existe/);
    await kn.deleteArea(dial.id, { withSubareas: true });
    areas = await kn.listAreas();
    expect(areas.some((a) => a.id === sub || a.id === dial.id)).toBe(false);
  });
});

describe("registros", () => {
  it("livro com campos próprios entra na busca pelo autor e pelo estado", async () => {
    const book = await kn.createRecord("book", { title: "Suma Teológica" });
    expect((await kn.getMeta(book.id)).reading).toBe("to_read");
    await kn.setMeta(book.id, { fields: { author: "Tomás de Aquino", publisher: "Loyola", year: "" }, reading: "reading" });
    const [r] = await kn.listRecords();
    expect(r.type).toBe("book");
    expect(r.meta.fields).toEqual({ author: "Tomás de Aquino", publisher: "Loyola" });
    const hits = await searchAll("aquino");
    expect(hits.map((h) => h.ref)).toEqual([{ type: "item", id: book.id }]);
    await deleteItem(book.id);
    expect(await searchAll("aquino")).toHaveLength(0);
  });
  it("pergunta nasce aberta; valores inválidos são recusados", async () => {
    const q = await kn.createRecord("question", { title: "O que é o ente?" });
    expect((await kn.getMeta(q.id)).question).toBe("open");
    await expect(kn.setMeta(q.id, { reading: "talvez" })).rejects.toThrow(/inválido/);
  });
});

describe("coleções e grafo", () => {
  it("coleção reúne itens de áreas diferentes; o grafo mostra registros e itens ligados", async () => {
    const a = await kn.createRecord("concept", { title: "Ato e potência" });
    const b = await kn.createRecord("author", { title: "Aristóteles" });
    const note = await createItem({ kind: "note", title: "Dúvida da aula" });
    const task = await createItem({ kind: "note", title: "Solta" });
    await linkEntities({ type: "item", id: a.id }, { type: "item", id: b.id });
    await linkEntities({ type: "item", id: note.id }, { type: "item", id: a.id });
    const col = await kn.createCollection("Metafísica");
    await kn.addToCollection(col, a.id);
    await kn.addToCollection(col, note.id);
    await kn.addToCollection(col, note.id);
    expect((await kn.collectionItems(col)).map((i) => i.title)).toEqual(["Ato e potência", "Dúvida da aula"]);
    expect((await kn.listCollections())[0].count).toBe(2);
    const g = await kn.graphData();
    expect(g.nodes.map((n) => n.title).sort()).toEqual(["Aristóteles", "Ato e potência", "Dúvida da aula"]);
    expect(g.nodes.some((n) => n.id === task.id)).toBe(false);
    expect(g.edges).toHaveLength(2);
  });
});
