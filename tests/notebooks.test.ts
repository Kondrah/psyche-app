import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, memoryDb } from "./helpers";
import { migrate } from "../src/db/migrate";
import { MIGRATIONS } from "../src/db/migrations";
import * as nb from "../src/db/repositories/notebooks";
import { createItem, deleteItem, getItem, setArchived, updateItem } from "../src/db/repositories/items";
import { relatedTo } from "../src/db/repositories/relations";
import { HIGHLIGHT_END, HIGHLIGHT_START } from "../src/db/repositories/search";
import { diffStats, lineDiff } from "../src/lib/diff";
import { wordCount } from "../src/lib/text";
import { Db, getDb, setDb } from "../src/db/client";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});

const titles = (pages: { title: string }[]) => pages.map((p) => p.title);
const MIN = 60_000;

describe("cadernos", () => {
  it("uma instalação nova começa sem cadernos de exemplo (v27)", async () => {
    expect(await nb.listNotebooks()).toEqual([]);
    const left = await getDb().select<{ id: string }>("SELECT id FROM categories WHERE id LIKE 'seed-note-%' OR id LIKE 'seed-prayer-%' OR id LIKE 'seed-treasure-%'");
    expect(left).toEqual([]);
  });

  it("num banco já em uso, os cadernos que existiam continuam, mesmo vazios", async () => {
    const db = memoryDb();
    setDb(db);
    await migrate(db, MIGRATIONS.filter((m) => m.version <= 26));
    await db.execute("INSERT INTO settings (key, value) VALUES ('backup.lastAt', '1')");
    await migrate(db);
    const list = await nb.listNotebooks();
    expect(list.map((n) => n.name)).toEqual(["Idéias", "Pensamentos Filosóficos", "Insights Programação", "Dúvidas da aula"]);
    expect(list.every((n) => n.pageCount === 0 && n.description === "")).toBe(true);
  });

  it("cria, renomeia, recusa nome repetido, arquiva e reordena", async () => {
    const id = await nb.createNotebook({ name: "Diário de leituras", description: "  Notas soltas de leitura " });
    await expect(nb.createNotebook({ name: "diário de leituras" })).rejects.toThrow(/Já existe/);
    await nb.updateNotebook(id, { name: "Leituras", cover: "builtin:anotacoes" });
    const got = (await nb.getNotebook(id))!;
    expect([got.name, got.description, got.cover]).toEqual(["Leituras", "Notas soltas de leitura", "builtin:anotacoes"]);
    await nb.setNotebookArchived(id, true);
    expect((await nb.listNotebooks()).some((n) => n.id === id)).toBe(false);
    expect((await nb.listNotebooks({ archived: true })).map((n) => n.id)).toEqual([id]);
    await nb.setNotebookArchived(id, false);
    const ids = (await nb.listNotebooks()).map((n) => n.id).reverse();
    await nb.reorderNotebooks(ids);
    expect((await nb.listNotebooks()).map((n) => n.id)).toEqual(ids);
  });

  it("excluir o caderno preserva as páginas como folhas soltas, no fim", async () => {
    const id = await nb.createNotebook({ name: "Rascunhos" });
    await nb.createPage(null, { title: "Solta antiga" });
    await nb.createPage(id, { title: "A" });
    await nb.createPage(id, { title: "B" });
    await nb.deleteNotebook(id);
    expect(titles(await nb.listPages(null))).toEqual(["Solta antiga", "A", "B"]);
    expect(await nb.loosePagesCount()).toBe(3);
  });
});

describe("páginas", () => {
  it("são numeradas na ordem do caderno, de qualquer ponto de criação, e a numeração não tem buracos", async () => {
    const id = await nb.createNotebook({ name: "Caderno" });
    const a = await nb.createPage(id, { title: "A" });
    await createItem({ kind: "note", categoryId: id, title: "B" }); // ex.: captura rápida / Ctrl+Shift+N
    const c = await nb.createPage(id, { title: "C" });
    await nb.createPage(id, { title: "A½", after: a.id });
    let pages = await nb.listPages(id);
    expect(pages.map((p) => `${p.number}:${p.title}`)).toEqual(["1:A", "2:A½", "3:B", "4:C"]);

    await setArchived(pages[1].id, true);
    pages = await nb.listPages(id);
    expect(pages.map((p) => `${p.number}:${p.title}`)).toEqual(["1:A", "2:B", "3:C"]);
    expect(titles(await nb.listPages(id, { archived: true }))).toEqual(["A½"]);

    const ctx = (await nb.pageContext(c.id))!;
    expect([ctx.page.number, ctx.prev?.title, ctx.next, ctx.total]).toEqual([3, "B", null, 3]);
  });

  it("move para cima/baixo e para outro caderno (vai para o fim dele)", async () => {
    const x = await nb.createNotebook({ name: "X" });
    const y = await nb.createNotebook({ name: "Y" });
    const [a, b, c] = [await nb.createPage(x, { title: "A" }), await nb.createPage(x, { title: "B" }), await nb.createPage(x, { title: "C" })];
    await nb.movePage(c.id, "up");
    expect(titles(await nb.listPages(x))).toEqual(["A", "C", "B"]);
    await nb.movePage(a.id, "up"); // já é a primeira: nada muda
    await nb.movePage(a.id, "down");
    expect(titles(await nb.listPages(x))).toEqual(["C", "A", "B"]);
    await nb.createPage(y, { title: "Y1" });
    await nb.movePageTo(b.id, y);
    expect(titles(await nb.listPages(y))).toEqual(["Y1", "B"]);
    await nb.renumber([b.id, (await nb.listPages(y))[0].id]);
    expect(titles(await nb.listPages(y))).toEqual(["B", "Y1"]);
  });

  it("anotações que já existiam antes da v8 ganham posição na ordem de criação", async () => {
    // Simula dados antigos: remove as linhas de nb_pages e reaplica a instrução da migração.
    const id = await nb.createNotebook({ name: "Antigo" });
    const p1 = await nb.createPage(id, { title: "1" });
    const p2 = await nb.createPage(id, { title: "2" });
    await db.execute("UPDATE items SET created_at = CASE id WHEN ? THEN '2026-01-01T00:00:00.000Z' ELSE '2026-01-02T00:00:00.000Z' END WHERE id IN (?, ?)", [p1.id, p1.id, p2.id]);
    await db.execute("DELETE FROM nb_pages");
    expect(titles(await nb.listPages(id))).toEqual(["1", "2"]); // sem linha: ordena pela criação
    const { MIGRATIONS } = await import("../src/db/migrations");
    const backfill = MIGRATIONS.find((m) => m.version === 8)!.statements.find((s) => s.includes("ROW_NUMBER()"))!;
    await db.execute(backfill);
    const rows = await db.select<{ item_id: string; position: number }>("SELECT item_id, position FROM nb_pages ORDER BY position");
    expect(rows.map((r) => [r.item_id, Number(r.position)])).toEqual([[p1.id, 1], [p2.id, 2]]);
  });

  it("marcadores, favoritas e fixadas atravessam cadernos; caderno arquivado sai das listas", async () => {
    const x = await nb.createNotebook({ name: "X" });
    const y = await nb.createNotebook({ name: "Y" });
    await nb.createPage(x, { title: "X1" });
    const x2 = await nb.createPage(x, { title: "X2" });
    const y1 = await nb.createPage(y, { title: "Y1" });
    await nb.setBookmark(x2.id, "  definição de ato ");
    await nb.setBookmark(y1.id, "");
    await updateItem(y1.id, { favorite: true });
    const marks = await nb.listBookmarks();
    expect(marks.map((m) => [m.title, m.bookmark, m.number, m.notebookName])).toEqual([
      ["X2", "definição de ato", 2, "X"],
      ["Y1", "", 1, "Y"],
    ]);
    expect((await nb.getNotebook(x))!.bookmarkCount).toBe(1);
    expect(titles(await nb.listFavoritePages())).toEqual(["Y1"]);
    await nb.setNotebookArchived(y, true);
    expect(titles(await nb.listBookmarks())).toEqual(["X2"]);
    expect(await nb.listFavoritePages()).toHaveLength(0);
    await nb.setBookmark(x2.id, null);
    expect(await nb.listBookmarks()).toHaveLength(0);
  });
});

describe("busca no conteúdo", () => {
  it("encontra pelo texto, sem acentos, restrita ao caderno quando pedido", async () => {
    const x = await nb.createNotebook({ name: "X" });
    const y = await nb.createNotebook({ name: "Y" });
    await nb.createPage(x, { title: "Aula 3", content: "A **potência** passa ao ato." });
    await nb.createPage(y, { title: "Outra", content: "Potencia e ato em Aristóteles" });
    const arch = await nb.createPage(x, { title: "Velha", content: "potência antiga" });
    await setArchived(arch.id, true);
    const all = await nb.searchPages("potencia");
    expect(all.map((h) => h.title).sort()).toEqual(["Aula 3", "Outra"]);
    const onlyX = await nb.searchPages("potencia", x);
    expect(onlyX.map((h) => [h.title, h.notebookName])).toEqual([["Aula 3", "X"]]);
    expect(onlyX[0].snippet).toContain(`${HIGHLIGHT_START}potência${HIGHLIGHT_END}`);
    expect(onlyX[0].snippet).not.toContain("**");
    expect(await nb.searchPages("potencia", null)).toHaveLength(0);
    expect(await nb.searchPages('  "*  ')).toHaveLength(0);
  });
});

describe("histórico de versões", () => {
  it("não guarda rascunhos de página recém-criada; depois guarda no máximo um a cada intervalo", async () => {
    const p = await nb.createPage(null, { title: "Ensaio", content: "v1" });
    const t0 = new Date(p.createdAt).getTime();
    expect(await nb.snapshotBeforeEdit(p.id, t0 + MIN)).toBe(false);
    expect(await nb.snapshotBeforeEdit(p.id, t0 + 11 * MIN)).toBe(true);
    await updateItem(p.id, { content: "v2" });
    expect(await nb.snapshotBeforeEdit(p.id, t0 + 15 * MIN)).toBe(false); // dentro do intervalo
    expect(await nb.snapshotBeforeEdit(p.id, t0 + 25 * MIN)).toBe(true);
    // Sem mudança desde o último snapshot: nada a guardar.
    expect(await nb.snapshotBeforeEdit(p.id, t0 + 60 * MIN)).toBe(false);
    const versions = await nb.listVersions(p.id);
    expect(versions.map((v) => v.chars)).toEqual([2, 2]);
    expect((await nb.getVersion(versions[1].id))!.content).toBe("v1");
  });

  it("página vazia não gera versão; versão manual ignora o intervalo mas não duplica", async () => {
    const empty = await nb.createPage(null);
    expect(await nb.snapshotBeforeEdit(empty.id, Date.now() + 60 * MIN)).toBe(false);
    const p = await nb.createPage(null, { title: "T", content: "texto" });
    expect(await nb.saveVersionNow(p.id)).toBe(true);
    expect(await nb.saveVersionNow(p.id)).toBe(false);
    expect((await nb.listVersions(p.id))[0].reason).toBe("manual");
  });

  it("restaurar guarda o estado atual antes, atualiza título, texto e links", async () => {
    const target = await createItem({ kind: "knowledge", title: "Alvo" });
    const p = await nb.createPage(null, { title: "Original", content: `ver [Alvo](#/item/${target.id})` });
    await nb.saveVersionNow(p.id);
    await nb.savePageEdits(p.id, { title: "Reescrita", content: "sem link" });
    expect((await relatedTo({ type: "item", id: p.id })).length).toBe(0);
    const [manual] = await nb.listVersions(p.id);
    await nb.restoreVersion(manual.id);
    const now = (await getItem(p.id))!;
    expect([now.title, now.content]).toEqual(["Original", `ver [Alvo](#/item/${target.id})`]);
    expect((await relatedTo({ type: "item", id: p.id })).map((r) => r.ref.id)).toEqual([target.id]);
    const after = await nb.listVersions(p.id);
    expect(after[0].reason).toBe("restore");
    expect(after[0].title).toBe("Reescrita");
  });

  it("guarda no máximo MAX_VERSIONS e apaga tudo junto com a página", async () => {
    const p = await nb.createPage(null, { title: "T", content: "0" });
    for (let i = 1; i <= nb.MAX_VERSIONS + 5; i++) {
      await updateItem(p.id, { content: String(i) });
      await nb.saveVersionNow(p.id);
    }
    const versions = await nb.listVersions(p.id);
    expect(versions).toHaveLength(nb.MAX_VERSIONS);
    expect((await nb.getVersion(versions[0].id))!.content).toBe(String(nb.MAX_VERSIONS + 5));
    await deleteItem(p.id);
    const left = await db.select<{ n: number }>("SELECT (SELECT COUNT(*) FROM item_versions) + (SELECT COUNT(*) FROM nb_pages) AS n");
    expect(Number(left[0].n)).toBe(0);
  });
});

describe("diferença entre versões", () => {
  it("marca linhas removidas e adicionadas, preservando as comuns", () => {
    const d = lineDiff("a\nb\nc\nd", "a\nB\nc\nd\ne");
    expect(d).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
      { op: "add", text: "B" },
      { op: "same", text: "c" },
      { op: "same", text: "d" },
      { op: "add", text: "e" },
    ]);
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 });
    expect(lineDiff("x", "x")).toEqual([{ op: "same", text: "x" }]);
  });
  it("conta palavras ignorando a sintaxe Markdown e os endereços de links", () => {
    expect(wordCount("# Título\n\n- **ato** e [potência](#/item/0f0e) d’água")).toBe(5);
    expect(wordCount("")).toBe(0);
  });
});

describe("numeração romana das preliminares", () => {
  it("romanos até o limite, depois arábicos a partir de 1", async () => {
    const { toRoman, folioLabel } = await import("../src/lib/roman");
    expect([1, 4, 9, 14, 40, 90, 1994].map(toRoman)).toEqual(["i", "iv", "ix", "xiv", "xl", "xc", "mcmxciv"]);
    expect([1, 2, 3, 4].map((n) => folioLabel(n, 2))).toEqual(["i", "ii", "1", "2"]);
    expect(folioLabel(0, 2)).toBe("");
  });

  it("o caderno guarda as preliminares e as páginas saem com o fólio", async () => {
    await freshDb();
    const id = await nb.createNotebook({ name: "Tese" });
    for (const t of ["Dedicatória", "Sumário", "Introdução"]) await nb.createPage(id, { title: t });
    await nb.updateNotebook(id, { frontMatter: 2 });
    expect((await nb.listPages(id)).map((p) => p.folio)).toEqual(["i", "ii", "1"]);
    expect((await nb.getNotebook(id))?.frontMatter).toBe(2);
    await expect(nb.updateNotebook(id, { frontMatter: -1 })).rejects.toThrow();
  });
});

describe("modelos de página", () => {
  it("cada modelo cria uma página com a estrutura, no fim do caderno", async () => {
    const { NOTE_TEMPLATES } = await import("../src/content/noteTemplates");
    await freshDb();
    const id = await nb.createNotebook({ name: "Aulas" });
    expect(NOTE_TEMPLATES.map((t) => t.key)).toEqual(["aula", "leitura", "reuniao", "homilia"]);
    for (const t of NOTE_TEMPLATES) await nb.createPage(id, { title: t.title, content: t.content });
    const pages = await nb.listPages(id);
    expect(pages.map((p) => p.title.trim())).toEqual(["Aula:", "Leitura:", "Reunião:", "Homilia:"]);
    expect(pages[0].content).toMatch(/## Pontos principais/);
  });
});

describe("sumário da página", () => {
  it("lista #, ## e ### fora de blocos de código", async () => {
    const { outline } = await import("../src/lib/text");
    expect(outline("# Um\ntexto\n## Dois **forte**\n```\n# não\n```\n### Três ##\n#### quatro")).toEqual([
      { level: 1, text: "Um" },
      { level: 2, text: "Dois forte" },
      { level: 3, text: "Três" },
    ]);
  });
});

describe("meta de palavras e sequência", () => {
  it("conta só palavras novas por dia e a sequência de dias seguidos", async () => {
    await freshDb();
    const page = await nb.createPage(null, { title: "Diário" });
    const at = (d: string) => new Date(`${d}T10:00:00`);
    await nb.savePageEdits(page.id, { content: "um dois três" }, at("2026-11-01"));
    await nb.savePageEdits(page.id, { content: "um dois três quatro cinco" }, at("2026-11-02"));
    await nb.savePageEdits(page.id, { content: "um" }, at("2026-11-03")); // apagar não desconta nem conta
    await nb.savePageEdits(page.id, { content: "um seis sete" }, at("2026-11-03"));
    expect(await nb.writingStats("2026-11-03")).toEqual({ today: 2, streak: 3 });
    expect(await nb.writingStats("2026-11-04")).toEqual({ today: 0, streak: 3 }); // hoje ainda não escreveu
    expect(await nb.writingStats("2026-11-05")).toEqual({ today: 0, streak: 0 });
    await expect(nb.setWordGoal(0)).rejects.toThrow();
    await nb.setWordGoal(500);
    expect(await nb.getWordGoal()).toBe(500);
  });
});

describe("exportar caderno", () => {
  it("folha de rosto, sumário e páginas na ordem, com fólio", async () => {
    const { notebookMarkdown } = await import("../src/lib/text");
    const md = notebookMarkdown({ name: "Tese", description: "Rascunhos" }, [
      { title: "Dedicatória", content: "A quem lê.", folio: "i" },
      { title: "Introdução", content: "## Problema\n\nTexto.", folio: "1" },
    ]);
    expect(md).toBe(
      "# Tese\n\nRascunhos\n\n## Sumário\n\n- p. i · Dedicatória\n- p. 1 · Introdução\n\n---\n\n## Dedicatória\n\n*p. i*\n\nA quem lê.\n\n---\n\n## Introdução\n\n*p. 1*\n\n## Problema\n\nTexto.\n",
    );
  });
});
