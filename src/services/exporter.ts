import { getDb } from "../db/client";
import { KIND_LABEL } from "../config/areas";
import { Category, Item, Tag } from "../types/models";

export interface MarkdownFile {
  folder: string;
  name: string;
  content: string;
}

const yamlString = (s: string) => JSON.stringify(s);

const fileStem = (title: string) => (title.trim() || "Sem título").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").slice(0, 120);

/**
 * Converte itens em arquivos Markdown com metadados (front matter YAML). Links internos
 * `#/item/<id>` são reescritos como links relativos para o arquivo exportado, então a
 * pasta funciona em outros editores Markdown (Obsidian, VS Code, etc.).
 */
export function buildMarkdownFiles(items: Item[], categories: Category[], tagsByItem: Map<string, Tag[]>): MarkdownFile[] {
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  // Nomes únicos por pasta, para que links reescritos apontem para o arquivo certo.
  const nameOf = new Map<string, string>();
  const used = new Set<string>();
  for (const i of items) {
    const base = fileStem(i.title);
    let name = base;
    for (let n = 2; used.has(`${i.kind}/${name.toLowerCase()}`); n++) name = `${base} (${n})`;
    used.add(`${i.kind}/${name.toLowerCase()}`);
    nameOf.set(i.id, name);
  }
  const pathOf = new Map(items.map((i) => [i.id, `${KIND_LABEL[i.kind]}/${nameOf.get(i.id)}.md`]));

  return items.map((item) => {
    const tags = (tagsByItem.get(item.id) ?? []).map((t) => t.name);
    const meta = [
      "---",
      `title: ${yamlString(item.title || "Sem título")}`,
      `area: ${yamlString(KIND_LABEL[item.kind])}`,
      item.categoryId && catName.get(item.categoryId) ? `category: ${yamlString(catName.get(item.categoryId)!)}` : null,
      tags.length ? `tags: [${tags.map(yamlString).join(", ")}]` : null,
      item.url ? `url: ${yamlString(item.url)}` : null,
      item.description ? `description: ${yamlString(item.description)}` : null,
      `created: ${item.createdAt}`,
      `updated: ${item.updatedAt}`,
      item.archivedAt ? `archived: ${item.archivedAt}` : null,
      item.favorite ? "favorite: true" : null,
      "---",
      "",
    ].filter((l) => l !== null);
    const body = item.content.replace(/\]\(#\/item\/([0-9a-f-]{36})\)/gi, (whole, id: string) => {
      const target = pathOf.get(id.toLowerCase());
      return target ? `](../${encodeURI(target)})` : whole;
    });
    const heading = item.content.trimStart().startsWith("# ") ? "" : `# ${item.title || "Sem título"}\n\n`;
    return { folder: KIND_LABEL[item.kind], name: nameOf.get(item.id)!, content: `${meta.join("\n")}${heading}${body}\n` };
  });
}

/**
 * Tabelas de dados, lidas do próprio banco: uma lista fixa ficaria defasada a cada migração nova.
 * Só ficam de fora o controle de migrações (a versão vai em `schemaVersion`) e o índice de busca,
 * que é derivado dos outros dados e reconstruível.
 */
async function dataTables(): Promise<string[]> {
  const rows = await getDb().select<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE 'search\\_index%' ESCAPE '\\' AND name <> 'schema_migrations'
     ORDER BY name`,
  );
  return rows.map((r) => r.name);
}

/** Exportação completa dos dados estruturados em JSON (útil para auditoria ou migração). */
export async function buildJsonExport(): Promise<string> {
  const data: Record<string, unknown[]> = {};
  for (const t of await dataTables()) data[t] = await getDb().select(`SELECT * FROM "${t}"`);
  const version = await getDb().select<{ v: number }>("SELECT MAX(version) AS v FROM schema_migrations");
  return JSON.stringify({ app: "Psyché", schemaVersion: Number(version[0]?.v ?? 0), exportedAt: new Date().toISOString(), data }, null, 2);
}
