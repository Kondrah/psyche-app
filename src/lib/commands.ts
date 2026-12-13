/**
 * Paleta de comandos (Ctrl+K e ">"): a lista de ações e o filtro, sem React, para poder testar.
 *
 * O filtro ignora acentos e caixa; cada palavra digitada precisa ser o começo de alguma palavra
 * do comando (título, grupo ou sinônimos). Comandos cujo título começa pela busca vêm antes.
 */

export type CommandAction =
  | { type: "go"; to: string }
  | { type: "task" }
  | { type: "capture" }
  | { type: "expense" }
  | { type: "note"; notebookId: string | null }
  | { type: "pomodoro"; subjectId: string };

export interface Command {
  id: string;
  title: string;
  group: string;
  /** Sinônimos que também casam com a busca (não aparecem). */
  keywords?: string;
  /** Quando existe, Enter pede um texto antes de executar. */
  input?: string;
  action: CommandAction;
}

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

export function matchCommands(commands: Command[], query: string): Command[] {
  const q = words(query);
  if (!q.length) return commands;
  const scored: { c: Command; score: number; i: number }[] = [];
  commands.forEach((c, i) => {
    const hay = words(`${c.title} ${c.group} ${c.keywords ?? ""}`);
    if (!q.every((t) => hay.some((w) => w.startsWith(t)))) return;
    const title = fold(c.title);
    const score = title.startsWith(q.join(" ")) ? 0 : words(c.title).some((w) => w.startsWith(q[0])) ? 1 : 2;
    scored.push({ c, score, i });
  });
  return scored.sort((a, b) => a.score - b.score || a.i - b.i).map((s) => s.c);
}

export interface CommandSources {
  /** Rotas de navegação: [rótulo, caminho, grupo]. */
  places: [string, string, string][];
  notebooks: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
}

export function buildCommands(src: CommandSources): Command[] {
  const out: Command[] = [
    { id: "task", title: "Nova tarefa", group: "Criar", keywords: "tarefa fazer todo", input: "Título da tarefa (aceita hoje, amanhã, sex, 20/11, !)", action: { type: "task" } },
    { id: "capture", title: "Capturar uma linha", group: "Criar", keywords: "triagem inbox caixa", input: "Escreva como na captura rápida", action: { type: "capture" } },
    { id: "expense", title: "Registrar gasto", group: "Tesouro", keywords: "despesa movimentacao dinheiro compra", action: { type: "expense" } },
    { id: "note:loose", title: "Nova folha solta", group: "Anotações", keywords: "nota anotacao pagina", action: { type: "note", notebookId: null } },
    { id: "rosary", title: "Abrir o Rosário", group: "Orações", keywords: "terco rezar", action: { type: "go", to: "/oracoes/rosario" } },
  ];
  for (const n of src.notebooks)
    out.push({ id: `note:${n.id}`, title: `Nova página em ${n.name}`, group: "Anotações", keywords: "nota anotacao caderno", action: { type: "note", notebookId: n.id } });
  for (const s of src.subjects)
    out.push({ id: `pomo:${s.id}`, title: `Iniciar Pomodoro: ${s.name}`, group: "Estudos", keywords: "cronometro estudar foco", action: { type: "pomodoro", subjectId: s.id } });
  for (const [label, to, group] of src.places) out.push({ id: `go:${to}`, title: `Ir para ${label}`, group, keywords: "abrir aba", action: { type: "go", to } });
  return out;
}
