/**
 * Captura e triagem. `saveCapture` grava o que `parseCapture` reconheceu na área certa; o que
 * não tem destino claro fica em `inbox` até a triagem ("A Triagem", a primeira tarefa de Psiquê:
 * separar os grãos misturados).
 */
import { getDb } from "../client";
import { ChangeTopic, emitChange } from "../../lib/events";
import { Capture, CaptureKind, parseCapture } from "../../lib/capture";
import { today } from "../../lib/dates";
import { newId, nowIso, requireText, ValidationError } from "../../lib/util";
import { getSetting } from "./settings";
import { createTask } from "./tasks";
import { listProjects } from "./projects";
import { RECURRENCE_LABEL } from "../../lib/recurrence";
import { createItem } from "./items";
import { createRecord } from "./knowledge";
import { createIntention } from "./prayer";
import { createTransaction, listAccounts, listFinCategories } from "./finance";

const db = () => getDb();

export interface InboxEntry {
  id: string;
  text: string;
  createdAt: string;
}

export interface SavedCapture {
  kind: CaptureKind;
  id: string;
  /** Onde abrir o resultado. */
  route: string;
  label: string;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/** Conta usada para gastos capturados: a escolhida em Configurações ou a primeira conta ativa. */
async function captureAccount(): Promise<string> {
  const accounts = await listAccounts();
  const chosen = await getSetting<string | null>("capture.accountId", null);
  const acc = accounts.find((a) => a.id === chosen) ?? accounts[0];
  if (!acc) throw new ValidationError("Para capturar gastos, crie antes uma conta no Tesouro.");
  return acc.id;
}

/** Projeto ativo cujo nome começa (ou, na falta, contém) o texto escrito depois do "@". */
export async function findProject(text: string): Promise<{ id: string; title: string } | null> {
  const q = norm(text).replace(/[-_]/g, " ");
  const active = (await listProjects(today())).filter((p) => p.status !== "done");
  return active.find((p) => norm(p.title).startsWith(q)) ?? active.find((p) => norm(p.title).includes(q)) ?? null;
}

/** Grava a captura no destino. Lança erro sem gravar nada se faltar algo (ex.: conta). */
export async function saveCapture(c: Capture, ref = today()): Promise<SavedCapture> {
  const title = c.title.trim();
  switch (c.kind) {
    case "task": {
      const project = c.project ? await findProject(c.project) : null;
      const t = await createTask({ title, dueDate: c.date, dueTime: c.time, priority: c.priority, recurrence: c.recurrence, projectId: project?.id ?? null });
      const when = c.date ? ` para ${c.date.split("-").reverse().slice(0, 2).join("/")}${c.time ? ` às ${c.time}` : ""}` : "";
      const extra = [c.recurrence ? RECURRENCE_LABEL[c.recurrence].toLowerCase() : null, project ? `em ${project.title}` : null].filter(Boolean).join(", ");
      return {
        kind: "task",
        id: t.id,
        route: project && !c.date ? `/projetos/${project.id}` : c.date === ref ? "/" : "/semana",
        label: `Tarefa${when}${extra ? ` (${extra})` : ""}: ${t.title}`,
      };
    }
    case "expense":
    case "income": {
      const kind = c.kind;
      const accountId = await captureAccount();
      const cats = await listFinCategories(kind);
      const cat = c.tags.map(norm).map((tag) => cats.find((x) => norm(x.name) === tag)).find(Boolean);
      const [id] = await createTransaction({ kind, amount: c.amount!, date: c.date ?? ref, description: title, accountId, categoryId: cat?.id ?? null });
      return { kind, id, route: "/tesouro/movimentacoes", label: `${kind === "income" ? "Receita registrada" : "Gasto registrado"}: ${title}` };
    }
    case "question": {
      const item = await createRecord("question", { title: requireText(title, "Pergunta", 300) });
      return { kind: "question", id: item.id, route: `/item/${item.id}`, label: `Pergunta no Conhecimento: ${title}` };
    }
    case "intention": {
      const id = await createIntention({ title: requireText(title, "Intenção", 300) });
      return { kind: "intention", id, route: "/oracoes/intencoes", label: `Intenção: ${title}` };
    }
    case "note": {
      const item = await createItem({ kind: "note", title: title.slice(0, 300) });
      return { kind: "note", id: item.id, route: `/item/${item.id}`, label: `Anotação: ${title}` };
    }
    default: {
      const id = await addToInbox(c.raw);
      return { kind: "inbox", id, route: "/triagem", label: "Na caixa de entrada" };
    }
  }
}

/** Atalho: interpreta e grava. */
export const capture = (text: string, ref = today()) => saveCapture(parseCapture(text, ref), ref);

export async function addToInbox(text: string): Promise<string> {
  const id = newId();
  await db().execute("INSERT INTO inbox (id, text, created_at) VALUES (?, ?, ?)", [id, requireText(text, "Texto", 2000), nowIso()]);
  emitChange("inbox");
  return id;
}

export async function listInbox(): Promise<InboxEntry[]> {
  const rows = await db().select<{ id: string; text: string; created_at: string }>(
    "SELECT id, text, created_at FROM inbox WHERE processed_at IS NULL ORDER BY created_at",
  );
  return rows.map((r) => ({ id: r.id, text: r.text, createdAt: r.created_at }));
}

export async function inboxCount(): Promise<number> {
  const [r] = await db().select<{ n: number }>("SELECT COUNT(*) AS n FROM inbox WHERE processed_at IS NULL");
  return Number(r?.n ?? 0);
}

/**
 * Tria um item: grava no destino escolhido (com o texto possivelmente editado) e marca a linha
 * como processada. "discard" só marca. Se o destino falhar, a linha continua na caixa.
 */
export async function triage(id: string, kind: Exclude<CaptureKind, "inbox"> | "discard", text?: string, ref = today()): Promise<SavedCapture | null> {
  const [row] = await db().select<{ text: string }>("SELECT text FROM inbox WHERE id = ? AND processed_at IS NULL", [id]);
  if (!row) throw new ValidationError("Este item já foi triado.");
  let saved: SavedCapture | null = null;
  if (kind !== "discard") {
    const parsed = parseCapture(text ?? row.text, ref);
    // O destino é o escolhido na triagem; data, valor e tags reconhecidos no texto são aproveitados.
    const c: Capture = { ...parsed, kind, title: parsed.kind === "inbox" ? parsed.raw : parsed.title };
    if ((kind === "expense" || kind === "income") && c.amount === null) throw new ValidationError("Escreva o valor no texto (ex.: 12,50) para registrar como gasto.");
    saved = await saveCapture(c, ref);
  }
  await db().execute("UPDATE inbox SET processed_at = ?, result_type = ?, result_id = ? WHERE id = ?", [nowIso(), kind, saved?.id ?? null, id]);
  emitChange("inbox");
  return saved;
}

/** Onde `triage` grava cada destino, para o desfazer apagar o que foi criado. */
const TRIAGE_TARGET: Partial<Record<string, { table: string; topics: ChangeTopic[] }>> = {
  task: { table: "tasks", topics: ["tasks"] },
  note: { table: "items", topics: ["items"] },
  question: { table: "items", topics: ["items", "knowledge"] },
  expense: { table: "fin_transactions", topics: ["finance"] },
  income: { table: "fin_transactions", topics: ["finance"] },
  intention: { table: "prayer_intentions", topics: ["prayer"] },
};

/**
 * Desfaz uma triagem: apaga o que ela criou e devolve o item à caixa, numa transação só. Sem apagar,
 * um gasto contaria duas vezes ao ser triado de novo. As tabelas auxiliares, as tags e as relações
 * saem pelos gatilhos e cascatas de cada tabela.
 */
export async function undoTriage(id: string): Promise<void> {
  const [row] = await db().select<{ result_type: string | null; result_id: string | null }>(
    "SELECT result_type, result_id FROM inbox WHERE id = ? AND processed_at IS NOT NULL",
    [id],
  );
  if (!row) return;
  const target = row.result_type ? TRIAGE_TARGET[row.result_type] : undefined;
  await db().transaction([
    ...(target && row.result_id ? [{ sql: `DELETE FROM ${target.table} WHERE id = ?`, params: [row.result_id] }] : []),
    { sql: "UPDATE inbox SET processed_at = NULL, result_type = NULL, result_id = NULL WHERE id = ?", params: [id] },
  ]);
  for (const topic of target?.topics ?? []) emitChange(topic);
  emitChange("inbox");
}

/**
 * Desfaz uma captura feita pela linha de captura: apaga o que ela criou (tarefa, gasto, pergunta,
 * intenção, anotação ou a linha na caixa de entrada).
 */
export async function undoCapture(saved: Pick<SavedCapture, "kind" | "id">): Promise<void> {
  if (saved.kind === "inbox") {
    await db().execute("DELETE FROM inbox WHERE id = ? AND processed_at IS NULL", [saved.id]);
    emitChange("inbox");
    return;
  }
  const target = TRIAGE_TARGET[saved.kind];
  if (!target) return;
  await db().execute(`DELETE FROM ${target.table} WHERE id = ?`, [saved.id]);
  for (const topic of target.topics) emitChange(topic);
}
