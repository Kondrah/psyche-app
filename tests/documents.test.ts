import { beforeEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { freshDb } from "./helpers";
import * as docs from "../src/db/repositories/documents";
import { deleteItem } from "../src/db/repositories/items";
import { searchAll } from "../src/db/repositories/search";
import { docxText, extractSync } from "../src/services/documents/extract";
import { groupOf, isExtractable } from "../src/lib/filetypes";

beforeEach(async () => {
  await freshDb();
});

const file = (name: string, sha = "a".repeat(64), size = 100) => ({
  storedPath: `1-${name}`,
  originalName: name,
  extension: name.split(".").pop()!,
  size,
  sha256: sha,
  modifiedMs: Date.UTC(2026, 0, 10),
});

describe("extração de texto", () => {
  it("DOCX: parágrafos e entidades", () => {
    const xml = `<w:document><w:body><w:p><w:r><w:t>Ética &amp; Política</w:t></w:r></w:p><w:p><w:r><w:t>Livro I</w:t></w:r></w:p></w:body></w:document>`;
    const bytes = zipSync({ "word/document.xml": strToU8(xml) });
    expect(docxText(bytes)).toBe("Ética & Política\nLivro I");
    expect(extractSync("docx", bytes).status).toBe("indexed");
  });
  it("texto vazio, formato sem suporte e arquivo corrompido são distinguidos", () => {
    expect(extractSync("txt", strToU8("   ")).status).toBe("empty");
    expect(extractSync("pptx", new Uint8Array([1, 2])).status).toBe("unsupported");
    expect(extractSync("docx", new Uint8Array([1, 2, 3])).status).toBe("failed");
  });
  it("tipos", () => {
    expect(groupOf("PDF")).toBe("pdf");
    expect(groupOf("xlsx")).toBe("sheet");
    expect(isExtractable("pptx")).toBe(false);
  });
});

describe("catálogo de documentos", () => {
  it("registra, detecta duplicata por conteúdo e por nome+tamanho", async () => {
    await docs.registerDocument(file("tese.pdf", "f".repeat(64), 5000), { title: "", folderId: null, categoryId: null });
    expect((await docs.findDuplicates({ sha256: "f".repeat(64), originalName: "outro.pdf", size: 1 }))[0].reason).toBe("conteúdo idêntico");
    expect((await docs.findDuplicates({ sha256: "0".repeat(64), originalName: "tese.pdf", size: 5000 }))[0].reason).toBe("mesmo nome e tamanho");
    expect(await docs.findDuplicates({ sha256: "0".repeat(64), originalName: "x.pdf", size: 1 })).toHaveLength(0);
    const [d] = await docs.listDocuments();
    expect(d.title).toBe("tese");
    expect(d.file?.textStatus).toBe("pending");
  });

  it("pastas: mover documentos, impedir ciclo e excluir sem apagar documentos", async () => {
    const a = await docs.createFolder("Universidade");
    const b = await docs.createFolder("Lógica", a);
    await expect(docs.moveFolder(a, b)).rejects.toThrow(/dentro dela mesma/);
    const id = await docs.registerDocument(file("prova.pdf"), { title: "Prova", folderId: b, categoryId: null });
    expect((await docs.listDocuments({ folderIds: [a, b] })).map((x) => x.id)).toEqual([id]);
    await docs.deleteFolder(a);
    expect(await docs.listFolders()).toHaveLength(0);
    expect((await docs.listDocuments({ folderId: "none" })).map((x) => x.id)).toEqual([id]);
  });

  it("renomear mantém o caminho guardado e a extensão", async () => {
    const id = await docs.registerDocument(file("scan001.pdf"), { title: "", folderId: null, categoryId: null });
    await docs.renameDocument(id, "Certidão de nascimento");
    const d = (await docs.getDocument(id))!;
    expect(d.title).toBe("Certidão de nascimento");
    expect(d.file?.originalName).toBe("Certidão de nascimento.pdf");
    expect(d.file?.storedPath).toBe("1-scan001.pdf");
  });

  it("texto extraído entra na busca e aponta para o documento, sem duplicar; sai ao excluir", async () => {
    const id = await docs.registerDocument(file("aula.txt"), { title: "Aula 3", folderId: null, categoryId: null });
    const d = (await docs.getDocument(id))!;
    await docs.saveExtraction(id, d.file!.attachmentId, "indexed", "silogismo categórico e termo médio");
    const r = await searchAll("silogismo");
    expect(r.map((x) => x.ref)).toEqual([{ type: "item", id }]);
    expect((await docs.getDocument(id))!.file?.textStatus).toBe("indexed");
    expect((await docs.listDocuments({ text: "termo médio" })).map((x) => x.id)).toEqual([id]);
    await deleteItem(id);
    expect(await searchAll("silogismo")).toHaveLength(0);
  });

  it("verificação de integridade marca ausentes", async () => {
    const id = await docs.registerDocument(file("sumiu.pdf"), { title: "", folderId: null, categoryId: null });
    const d = (await docs.getDocument(id))!;
    expect(await docs.recordIntegrity([{ attachmentId: d.file!.attachmentId, exists: false }])).toBe(1);
    expect((await docs.listDocuments({ view: "missing" })).map((x) => x.id)).toEqual([id]);
  });
});
