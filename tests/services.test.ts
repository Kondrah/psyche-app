import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as items from "../src/db/repositories/items";
import * as tags from "../src/db/repositories/tags";
import { listCategories } from "../src/db/repositories/categories";
import { buildJsonExport, buildMarkdownFiles } from "../src/services/exporter";
import { excerpt, splitCapture } from "../src/lib/text";
import { addDays, isValidLocalDate, isValidLocalDateTime, relativeDay, startOfWeek } from "../src/lib/dates";
import { normalizeUrl, ValidationError } from "../src/lib/util";
import { normalizePrefs, DEFAULT_PREFS } from "../src/state/prefs";
import { MIGRATIONS } from "../src/db/migrations";
import { getDb } from "../src/db/client";
import { addToInbox } from "../src/db/repositories/capture";

beforeEach(async () => {
  await freshDb();
});

describe("exportação Markdown", () => {
  it("gera front matter e reescreve links internos como relativos", async () => {
    const cats = await listCategories("knowledge");
    const a = await items.createItem({ kind: "knowledge", title: "Kant", categoryId: cats.find((c) => c.name === "Filosofia")!.id });
    const b = await items.createItem({ kind: "note", title: "Ideia", content: `ver [Kant](#/item/${a.id})` });
    await tags.addTag({ type: "item", id: a.id }, "moderna");
    const all = [(await items.getItem(a.id))!, (await items.getItem(b.id))!];
    const files = buildMarkdownFiles(all, cats, await tags.tagsForMany("item", [a.id, b.id]));
    const kant = files.find((f) => f.name === "Kant")!;
    expect(kant.folder).toBe("Conhecimento");
    expect(kant.content).toContain('category: "Filosofia"');
    expect(kant.content).toContain('tags: ["moderna"]');
    expect(files.find((f) => f.name === "Ideia")!.content).toContain("](../Conhecimento/Kant.md)");
  });

  it("evita nomes de arquivo duplicados", async () => {
    const a = await items.createItem({ kind: "note", title: "Mesma" });
    const b = await items.createItem({ kind: "note", title: "Mesma" });
    const files = buildMarkdownFiles([(await items.getItem(a.id))!, (await items.getItem(b.id))!], [], new Map());
    expect(files.map((f) => f.name).sort()).toEqual(["Mesma", "Mesma (2)"]);
  });

  it("exporta JSON com todas as tabelas", async () => {
    await items.createItem({ kind: "prayer", title: "Salmo 23" });
    const json = JSON.parse(await buildJsonExport());
    expect(json.schemaVersion).toBe(Math.max(...MIGRATIONS.map((m) => m.version)));
    expect(Object.keys(json.data)).toContain("fin_transactions");
    expect(json.data.items[0].title).toBe("Salmo 23");
    expect(Object.keys(json.data)).toContain("relations");
  });

  it("o JSON cobre toda tabela de dados, inclusive as de migrações futuras", async () => {
    const db = getDb();
    await db.execute("CREATE TABLE tabela_de_uma_migracao_futura (id TEXT)");
    await db.execute("INSERT INTO tabela_de_uma_migracao_futura VALUES ('x')");
    await addToInbox("item da caixa de entrada");
    const json = JSON.parse(await buildJsonExport());
    const all = await db.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    const outros = all.map((t) => t.name).filter((n) => !n.startsWith("sqlite_") && !n.startsWith("search_index") && n !== "schema_migrations");
    expect(Object.keys(json.data).sort()).toEqual(outros.sort());
    // Tabelas que a lista fixa antiga deixava de fora.
    for (const t of ["inbox", "fin_goals", "fin_assets", "fin_rules", "novenas", "purposes", "reading_books", "florilegium", "rule_blocks", "writing_log", "doc_text", "doc_expiry"]) expect(json.data).toHaveProperty(t);
    expect(json.data.inbox[0].text).toBe("item da caixa de entrada");
    expect(json.data.tabela_de_uma_migracao_futura).toEqual([{ id: "x" }]);
  });
});

describe("utilitários", () => {
  it("captura rápida divide título e corpo", () => {
    expect(splitCapture("Título\nlinha 1\nlinha 2")).toEqual({ title: "Título", content: "linha 1\nlinha 2" });
    expect(splitCapture("  só título ")).toEqual({ title: "só título", content: "" });
  });

  it("trecho remove a sintaxe Markdown", () => {
    expect(excerpt("## Título\n- **um** [link](#/item/x)\n```\ncode\n```")).toBe("Título um link");
  });

  it("datas locais", () => {
    expect(startOfWeek("2026-11-05")).toBe("2026-11-02");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(relativeDay("2026-11-03", "2026-11-02")).toBe("amanhã");
    expect(isValidLocalDate("2026-02-29")).toBe(false);
    expect(isValidLocalDateTime("2026-11-02T25:00")).toBe(false);
  });

  it("valida URLs e aceita endereço sem protocolo", () => {
    expect(normalizeUrl("exemplo.com/a")).toBe("https://exemplo.com/a");
    expect(normalizeUrl("")).toBeNull();
    expect(() => normalizeUrl("javascript:alert(1)")).toThrow(ValidationError);
  });

  it("preferências antigas recebem campos e seções novos", () => {
    const p = normalizePrefs({ areaOrder: ["prazos"], homeSections: [{ id: "focus", visible: false }] });
    expect(p.areaOrder[0]).toBe("prazos");
    expect(p.areaOrder).toHaveLength(DEFAULT_PREFS.areaOrder.length);
    expect(p.homeSections[0]).toEqual({ id: "focus", visible: false });
    expect(p.homeSections).toHaveLength(DEFAULT_PREFS.homeSections.length);
  });

  it("descarta seções salvas que não existem mais (relógio orbital)", () => {
    const saved = JSON.parse('{"homeSections":[{"id":"clock","visible":true},{"id":"focus","visible":true}]}');
    expect(normalizePrefs(saved).homeSections.map((s) => s.id)).not.toContain("clock");
  });
});
