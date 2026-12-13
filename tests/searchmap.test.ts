import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, memoryDb } from "./helpers";
import { getDb, setDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { MIGRATIONS } from "../src/db/migrations";
import * as items from "../src/db/repositories/items";
import * as tags from "../src/db/repositories/tags";
import { createTask, deleteTask, updateTask } from "../src/db/repositories/tasks";
import { searchAll } from "../src/db/repositories/search";

const one = async <T,>(sql: string, params: (string | number)[] = []) => (await getDb().select<T>(sql, params))[0];
const consistent = async () => {
  const idx = Number((await one<{ n: number }>("SELECT COUNT(*) AS n FROM search_index"))!.n);
  const map = Number((await one<{ n: number }>("SELECT COUNT(*) AS n FROM search_map"))!.n);
  const joined = Number(
    (await one<{ n: number }>("SELECT COUNT(*) AS n FROM search_map m JOIN search_index s ON s.rowid = m.rid AND s.entity_type = m.entity_type AND s.entity_id = m.entity_id"))!.n,
  );
  expect(map).toBe(idx);
  expect(joined).toBe(idx);
  return idx;
};

describe("índice de busca por rowid (P1-10, v26)", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("mantém uma linha por entidade ao criar, editar, etiquetar e excluir", async () => {
    const base = await consistent();
    const a = await items.createItem({ kind: "note", title: "Silogismo", content: "premissa maior" });
    const t = await createTask({ title: "Ler Aristóteles" });
    expect(await consistent()).toBe(base + 2);
    await items.updateItem(a.id, { content: "premissa menor e conclusão" });
    await updateTask(t.id, { notes: "Organon" });
    await tags.addTag({ type: "item", id: a.id }, "lógica");
    expect(await consistent()).toBe(base + 2);
    expect((await searchAll("conclusao")).map((r) => r.ref.id)).toEqual([a.id]);
    expect((await searchAll("premissa maior"))).toHaveLength(0);
    expect((await searchAll("logica")).map((r) => r.ref.id)).toContain(a.id);
    expect((await searchAll("organon")).map((r) => r.ref.id)).toEqual([t.id]);
    await items.deleteItem(a.id);
    await deleteTask(t.id);
    expect(await consistent()).toBe(base);
    expect(await searchAll("conclusao")).toHaveLength(0);
  });

  it("não reindexa quando muda só o que não entra na busca", async () => {
    const a = await items.createItem({ kind: "note", title: "Página", content: "texto" });
    // Uma linha mais nova no índice: se `a` for reindexada, ganha um rowid maior que o atual.
    await items.createItem({ kind: "note", title: "Outra" });
    const rid = async () => (await one<{ rid: number }>("SELECT rid FROM search_map WHERE entity_type = 'item' AND entity_id = ?", [a.id]))!.rid;
    const before = await rid();
    await items.updateItem(a.id, { favorite: true });
    expect(await rid()).toBe(before);
    await items.updateItem(a.id, { title: "Página nova" });
    expect(await rid()).not.toBe(before);
  });
});

describe("subida de um banco v25 com dados", () => {
  it("reconstrói o índice e o mapa sem perder nada", async () => {
    const db = memoryDb();
    setDb(db);
    await migrate(db, MIGRATIONS.filter((m) => m.version <= 25));
    const a = await items.createItem({ kind: "knowledge", title: "Tautologia", content: "sempre verdadeira" });
    await tags.addTag({ type: "item", id: a.id }, "definição");
    // Tarefa gravada como a v25 gravaria (o repositório atual já conta com tabelas mais novas).
    const t = { id: "t-v25" };
    await db.execute("INSERT INTO tasks (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)", [t.id, "Pagar boleto", "2026-11-01", "2026-11-01"]);
    const before = Number((await one<{ n: number }>("SELECT COUNT(*) AS n FROM search_index"))!.n);
    const report = await migrate(db);
    expect(report.applied).toContain(26);
    expect(await consistent()).toBe(before);
    expect((await searchAll("tautologia")).map((r) => r.ref.id)).toEqual([a.id]);
    expect((await searchAll("definicao")).map((r) => r.ref.id)).toEqual([a.id]);
    expect((await searchAll("boleto")).map((r) => r.ref.id)).toEqual([t.id]);
    // E os gatilhos novos funcionam sobre o banco migrado.
    await items.updateItem(a.id, { title: "Contradição" });
    expect(await searchAll("tautologia")).toHaveLength(0);
    await consistent();
  });
});
