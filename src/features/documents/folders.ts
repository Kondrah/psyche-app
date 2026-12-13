import { Folder } from "../../db/repositories/documents";

/** Pastas em ordem de árvore, com recuo, para selects. */
export function folderOptions(folders: Folder[]): { id: string; label: string; depth: number }[] {
  const out: { id: string; label: string; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const f of folders.filter((x) => x.parentId === parent)) {
      out.push({ id: f.id, label: `${"  ".repeat(depth)}${depth ? "└ " : ""}${f.name}`, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** A pasta e todas as subpastas (para mostrar o conteúdo de uma pasta incluindo o que está dentro). */
export function withDescendants(folders: Folder[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const f of folders) if (f.parentId === out[i]) out.push(f.id);
  return out;
}

export function folderPath(folders: Folder[], id: string | null): string {
  const parts: string[] = [];
  for (let p = id; p; p = folders.find((f) => f.id === p)?.parentId ?? null) parts.unshift(folders.find((f) => f.id === p)?.name ?? "?");
  return parts.join(" / ");
}
