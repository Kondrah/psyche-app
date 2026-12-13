import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { migrate } from "../src/db/migrate";
import { MIGRATIONS } from "../src/db/migrations";
import { getDb } from "../src/db/client";
import * as items from "../src/db/repositories/items";
import * as tasks from "../src/db/repositories/tasks";
import * as deadlines from "../src/db/repositories/deadlines";
import * as tags from "../src/db/repositories/tags";
import * as relations from "../src/db/repositories/relations";
import * as categories from "../src/db/repositories/categories";
import { searchAll, toFtsQuery } from "../src/db/repositories/search";
import { ValidationError } from "../src/lib/util";

beforeEach(async () => {
  await freshDb();
});

describe("migrações", () => {
  it("são idempotentes e registram a versão", async () => {
    const again = await migrate(getDb());
    expect(again.applied).toEqual([]);
    expect(again.current).toBe(Math.max(...MIGRATIONS.map((m) => m.version)));
  });

  it("criam as categorias da estrutura de referência", async () => {
    const names = (await categories.listCategories("knowledge")).map((c) => c.name);
    // As da referência (v2) continuam; a v7 acrescenta as artes liberais sem duplicar "Música".
    for (const n of ["Filosofia", "Computação", "Matemática", "Música", "Gramática", "Astronomia"]) expect(names).toContain(n);
    expect(names.filter((n) => n === "Música")).toHaveLength(1);
  });
});

describe("itens", () => {
  it("cria, edita e lê uma nota", async () => {
    const note = await items.createItem({ kind: "knowledge", title: "Aristóteles" });
    await items.updateItem(note.id, { content: "# Ética\nVirtude como meio-termo." });
    const read = await items.getItem(note.id);
    expect(read?.content).toContain("meio-termo");
    expect(read!.updatedAt >= note.updatedAt).toBe(true);
  });

  it("favoritar não altera a data de modificação", async () => {
    const n = await items.createItem({ kind: "note", title: "x" });
    await new Promise((r) => setTimeout(r, 5));
    await items.updateItem(n.id, { favorite: true });
    const read = await items.getItem(n.id);
    expect(read?.favorite).toBe(true);
    expect(read?.updatedAt).toBe(n.updatedAt);
  });

  it("arquiva e lista separadamente", async () => {
    const n = await items.createItem({ kind: "note", title: "arquivar" });
    await items.setArchived(n.id, true);
    expect(await items.listItems({ kind: "note" })).toHaveLength(0);
    expect(await items.listItems({ kind: "note", archived: true })).toHaveLength(1);
  });

  it("converte anotação em documento preservando conteúdo e tags", async () => {
    const n = await items.createItem({ kind: "note", title: "ideia", content: "texto original" });
    await tags.addTag({ type: "item", id: n.id }, "filosofia");
    await items.convertItem(n.id, "document");
    const read = await items.getItem(n.id);
    expect(read?.kind).toBe("document");
    expect(read?.content).toBe("texto original");
    expect((await tags.tagsFor({ type: "item", id: n.id })).map((t) => t.name)).toEqual(["filosofia"]);
  });

  it("rejeita tipos desconhecidos", async () => {
    await expect(items.createItem({ kind: "x" as never })).rejects.toBeInstanceOf(ValidationError);
  });

  it("excluir limpa tags, relações e busca", async () => {
    const a = await items.createItem({ kind: "knowledge", title: "Kant" });
    const b = await items.createItem({ kind: "knowledge", title: "Hume" });
    await tags.addTag({ type: "item", id: a.id }, "moderna");
    await relations.linkEntities({ type: "item", id: a.id }, { type: "item", id: b.id });
    await items.deleteItem(a.id);
    expect(await relations.relatedTo({ type: "item", id: b.id })).toHaveLength(0);
    expect(await searchAll("Kant")).toHaveLength(0);
    const counts = await getDb().select<{ n: number }>("SELECT COUNT(*) AS n FROM entity_tags");
    expect(Number(counts[0].n)).toBe(0);
  });

  it("remover categoria mantém os itens", async () => {
    const cat = await categories.createCategory("knowledge", "Teologia");
    const n = await items.createItem({ kind: "knowledge", title: "Agostinho", categoryId: cat.id });
    await categories.deleteCategory(cat.id);
    expect((await items.getItem(n.id))?.categoryId).toBeNull();
  });
});

describe("busca global", () => {
  it("ignora acentos e encontra por prefixo", async () => {
    await items.createItem({ kind: "prayer", title: "Oração da manhã", content: "Senhor, guia meus passos." });
    expect((await searchAll("oracao"))[0]?.title).toBe("Oração da manhã");
    expect((await searchAll("pass"))[0]?.title).toBe("Oração da manhã");
  });

  it("encontra tarefas, prazos e tags, informando o tipo", async () => {
    await tasks.createTask({ title: "Revisar cálculo", dueDate: "2026-11-03" });
    await deadlines.createDeadline({ title: "Entrega do artigo", dueAt: "2026-11-10T18:00", description: "cálculo" });
    const n = await items.createItem({ kind: "note", title: "Sem relação" });
    await tags.addTag({ type: "item", id: n.id }, "calculo");
    const kinds = (await searchAll("calculo")).map((r) => r.kind).sort();
    expect(kinds).toEqual(["deadline", "note", "task"]);
  });

  it("atualiza o índice ao renomear uma tag", async () => {
    const n = await items.createItem({ kind: "note", title: "nota" });
    const t = await tags.addTag({ type: "item", id: n.id }, "antigo");
    await tags.renameTag(t.id, "novo");
    expect(await searchAll("antigo")).toHaveLength(0);
    expect(await searchAll("novo")).toHaveLength(1);
  });

  it("neutraliza operadores na consulta", () => {
    expect(toFtsQuery('a "b" OR c*')).toBe('"a"* "b"* "OR"* "c"*');
    expect(toFtsQuery("   ")).toBeNull();
  });
});

describe("tarefas", () => {
  it("cria, conclui e calcula o progresso", async () => {
    const t = await tasks.createTask({ title: "Ler capítulo 3", dueDate: "2026-11-02", priority: 2 });
    await tasks.createTask({ title: "Exercícios", dueDate: "2026-11-02" });
    await tasks.setTaskDone(t.id, true);
    expect(await tasks.progressOn("2026-11-02")).toEqual({ done: 1, total: 2 });
  });

  it("move entre dias e identifica atrasadas", async () => {
    const t = await tasks.createTask({ title: "Pagar conta", dueDate: "2026-10-30" });
    expect((await tasks.overdueTasks("2026-11-02")).map((x) => x.id)).toEqual([t.id]);
    await tasks.moveTask(t.id, "2026-11-04");
    expect(await tasks.overdueTasks("2026-11-02")).toHaveLength(0);
    expect((await tasks.tasksOn("2026-11-04"))[0].id).toBe(t.id);
  });

  it("valida título e data", async () => {
    await expect(tasks.createTask({ title: "  " })).rejects.toBeInstanceOf(ValidationError);
    await expect(tasks.createTask({ title: "x", dueDate: "2026-02-30" })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("prazos", () => {
  it("detecta lembretes devidos uma única vez", async () => {
    const d = await deadlines.createDeadline({ title: "Prova", dueAt: "2026-11-05T10:00", remindMinutesBefore: 60 });
    expect(await deadlines.dueReminders(new Date(2026, 10, 5, 8, 0))).toHaveLength(0);
    expect((await deadlines.dueReminders(new Date(2026, 10, 5, 9, 1))).map((x) => x.id)).toEqual([d.id]);
    await deadlines.markNotified(d.id);
    expect(await deadlines.dueReminders(new Date(2026, 10, 5, 9, 30))).toHaveLength(0);
  });

  it("reagendar reativa o lembrete", async () => {
    const d = await deadlines.createDeadline({ title: "Prova", dueAt: "2026-11-05T10:00", remindMinutesBefore: 0 });
    await deadlines.markNotified(d.id);
    await deadlines.updateDeadline(d.id, { dueAt: "2026-11-06T10:00" });
    expect((await deadlines.getDeadline(d.id))?.notifiedAt).toBeNull();
  });

  it("identifica atrasos", async () => {
    const d = await deadlines.createDeadline({ title: "x", dueAt: "2026-11-01T10:00" });
    expect(deadlines.isOverdue(d, new Date(2026, 10, 2))).toBe(true);
    await deadlines.setDeadlineDone(d.id, true);
    expect(deadlines.isOverdue((await deadlines.getDeadline(d.id))!, new Date(2026, 10, 2))).toBe(false);
  });
});

describe("relações", () => {
  it("liga entidades de áreas diferentes nos dois sentidos", async () => {
    const doc = await items.createItem({ kind: "document", title: "Edital" });
    const d = await deadlines.createDeadline({ title: "Inscrição", dueAt: "2026-11-20T23:59" });
    await relations.linkEntities({ type: "deadline", id: d.id }, { type: "item", id: doc.id });
    await relations.linkEntities({ type: "item", id: doc.id }, { type: "deadline", id: d.id });
    const fromDoc = await relations.relatedTo({ type: "item", id: doc.id });
    expect(fromDoc).toHaveLength(1);
    expect(fromDoc[0].title).toBe("Inscrição");
    expect((await relations.relatedTo({ type: "deadline", id: d.id }))[0].title).toBe("Edital");
  });

  it("sincroniza links internos do texto", async () => {
    const a = await items.createItem({ kind: "knowledge", title: "A" });
    const b = await items.createItem({ kind: "knowledge", title: "B" });
    await relations.syncLinkRelations(a.id, `veja [B](#/item/${b.id})`);
    const back = await relations.relatedTo({ type: "item", id: b.id });
    expect(back).toMatchObject([{ title: "A", source: "link", direction: "in" }]);
    await relations.syncLinkRelations(a.id, "sem links");
    expect(await relations.relatedTo({ type: "item", id: b.id })).toHaveLength(0);
  });

  it("impede relacionar um item a si mesmo", async () => {
    const a = await items.createItem({ kind: "note", title: "A" });
    await expect(relations.linkEntities({ type: "item", id: a.id }, { type: "item", id: a.id })).rejects.toBeInstanceOf(ValidationError);
  });
});
