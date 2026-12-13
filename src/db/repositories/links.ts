/**
 * Ligações entre áreas (relatório externo, seção 8). Cada função cria o item numa área e o
 * relaciona com a origem; nada é copiado entre tabelas além do texto inicial que o usuário vê.
 */
import { getDb } from "../client";
import { formatShortDate } from "../../lib/dates";
import { listNotebooks, createNotebook, createPage, listPages } from "./notebooks";
import { linkEntities } from "./relations";
import { createCard, getSession, getSubject, listTopics } from "./study";
import { getItem } from "./items";
import { getMeta, listRecords } from "./knowledge";
import { PRAYERS } from "../../content/prayers";
import { createSubject, listCards, listSubjects } from "./study";

/** Caderno da matéria: um caderno com o nome da matéria (criado na primeira vez). */
export async function notebookForSubject(subjectId: string): Promise<string> {
  const subject = await getSubject(subjectId);
  if (!subject) throw new Error("Matéria não encontrada.");
  const existing = [...(await listNotebooks()), ...(await listNotebooks({ archived: true }))].find(
    (n) => n.name.localeCompare(subject.name, "pt-BR", { sensitivity: "base" }) === 0,
  );
  if (existing) return existing.id;
  return createNotebook({ name: subject.name, description: `Anotações de estudo de ${subject.name}.` });
}

const fmtDuration = (secs: number) => {
  const m = Math.round(secs / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
};

/**
 * "Registrar o que aprendeu": página nova no caderno da matéria, já com data, tópico e duração,
 * relacionada à matéria. Se a sessão não tem matéria, vai para as folhas soltas.
 */
export async function createSessionNote(sessionId: string): Promise<string> {
  const s = await getSession(sessionId);
  if (!s) throw new Error("Sessão não encontrada.");
  const topic = s.subjectId && s.topicId ? (await listTopics(s.subjectId)).find((t) => t.id === s.topicId)?.title : undefined;
  const notebook = s.subjectId ? await notebookForSubject(s.subjectId) : null;
  const what = topic ?? (s.goal || "Sessão de estudo");
  const lines = [
    `**Data:** ${formatShortDate(s.date)}${s.durationSeconds ? ` · **Duração:** ${fmtDuration(s.durationSeconds)}` : ""}${topic ? ` · **Tópico:** ${topic}` : ""}`,
    "",
    "## O que aprendi",
    "",
    "",
    "## Dúvidas",
    "",
  ];
  const page = await createPage(notebook, { title: `${formatShortDate(s.date)} · ${what}`, content: lines.join("\n") });
  if (s.subjectId) await linkEntities({ type: "item", id: page.id }, { type: "subject", id: s.subjectId });
  return page.id;
}

/** Notas já ligadas à matéria (para mostrar na página da matéria). */
export async function notesForSubject(subjectId: string): Promise<{ id: string; title: string; updatedAt: string }[]> {
  return getDb().select(
    `SELECT i.id, i.title, i.updated_at AS updatedAt FROM relations r JOIN items i ON i.id = r.a_id
     WHERE r.a_type = 'item' AND r.b_type = 'subject' AND r.b_id = ? AND i.kind = 'note' AND i.archived_at IS NULL
     UNION
     SELECT i.id, i.title, i.updated_at FROM relations r JOIN items i ON i.id = r.b_id
     WHERE r.b_type = 'item' AND r.a_type = 'subject' AND r.a_id = ? AND i.kind = 'note' AND i.archived_at IS NULL
     ORDER BY updatedAt DESC`,
    [subjectId, subjectId],
  );
}

/* ───────────── Conhecimento → cartões de revisão ───────────── */

export interface CardDraft {
  front: string;
  back: string;
}

/**
 * Rascunho de cartão a partir de um registro do Conhecimento (o usuário revisa antes de criar):
 * conceito → "O que é X?" / definição; citação → texto / autor e obra; pergunta → a pergunta /
 * a resposta registrada. O verso termina com um link para a fonte.
 */
export async function cardDraftFromRecord(itemId: string): Promise<CardDraft | null> {
  const item = await getItem(itemId);
  if (!item || item.kind !== "knowledge") return null;
  const f = (await getMeta(itemId)).fields;
  const source = `\n\nFonte: [${item.title || "registro"}](#/item/${item.id})`;
  switch (item.subtype) {
    case "concept":
      return { front: `O que é ${item.title || "este conceito"}?`, back: `${f.definition ?? ""}${source}`.trim() };
    case "quote":
      return { front: f.text || item.title, back: `${[f.author, f.work, f.locator].filter(Boolean).join(", ")}${source}`.trim() };
    case "question":
      return { front: item.title, back: `${f.respondeo || f.answer || ""}${source}`.trim() };
    default:
      return { front: item.title, back: source.trim() };
  }
}

export async function createCardFromRecord(itemId: string, subjectId: string, draft: CardDraft): Promise<string> {
  const id = await createCard({ subjectId, front: draft.front, back: draft.back });
  // A ficha do registro fica relacionada à matéria (o cartão em si não é uma entidade relacionável).
  await linkEntities({ type: "item", id: itemId }, { type: "subject", id: subjectId });
  return id;
}

/* ───────────── Bibliografia da matéria → obras ───────────── */

export interface LinkedWork {
  id: string;
  title: string;
  type: string | null;
}

/** Obras do Conhecimento (livros, artigos, referências) relacionadas à matéria. */
export async function worksForSubject(subjectId: string): Promise<LinkedWork[]> {
  return getDb().select<LinkedWork>(
    `SELECT i.id, i.title, i.subtype AS type FROM relations r
       JOIN items i ON i.id = CASE WHEN r.a_type = 'item' THEN r.a_id ELSE r.b_id END
     WHERE ((r.a_type = 'item' AND r.b_type = 'subject' AND r.b_id = ?) OR (r.b_type = 'item' AND r.a_type = 'subject' AND r.a_id = ?))
       AND i.kind = 'knowledge' AND i.subtype IN ('book','article','reference','course','lecture') AND i.archived_at IS NULL
     ORDER BY i.title COLLATE NOCASE`,
    [subjectId, subjectId],
  );
}

/* ───────────── Memorizar orações com cartões ───────────── */

export const MEMORIZE_SUBJECT = "Orações para memorizar";

/** Divide o texto em versos: linhas; linhas longas, também nas frases. */
export function prayerVerses(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => (line.length > 110 ? line.split(/(?<=[.;:!?])\s+/) : [line]))
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Cartões verso a verso de uma oração do acervo embutido (texto e fonte já declarados no app;
 * nada é composto): frente "…verso anterior", verso "o seguinte". Não duplica cartões.
 * Os cartões ficam na matéria "Orações para memorizar" (criada na primeira vez).
 */
export async function memorizePrayer(key: string): Promise<number> {
  const prayer = PRAYERS.find((p) => p.key === key);
  if (!prayer) throw new Error("Oração não encontrada no acervo.");
  const subjects = await listSubjects(true);
  const subjectId = subjects.find((s) => s.name === MEMORIZE_SUBJECT)?.id ?? (await createSubject({ name: MEMORIZE_SUBJECT, description: "Cartões para rezar de cor." }));
  const existing = new Set((await listCards({ subjectId, includeSuspended: true })).map((c) => c.front));
  const verses = prayerVerses(prayer.text);
  let created = 0;
  for (let i = 0; i < verses.length; i++) {
    const front = i === 0 ? `${prayer.title}: como começa?` : `${prayer.title}\n…${verses[i - 1]}`;
    if (existing.has(front)) continue;
    await createCard({ subjectId, front, back: `${verses[i]}\n\nFonte: ${prayer.source}` });
    created++;
  }
  return created;
}

/* ───────────── O custo do saber ───────────── */

export interface Purchase {
  id: string;
  date: string;
  description: string;
  amount: number;
}

/** Compras do Tesouro relacionadas à obra (despesas; estornos descontam). */
export async function purchasesFor(itemId: string): Promise<Purchase[]> {
  const rows = await getDb().select<{ id: string; date: string; description: string; amount: number; kind: string }>(
    `SELECT t.id, t.date, t.description, t.amount, t.kind FROM relations r
       JOIN fin_transactions t ON t.id = CASE WHEN r.a_type = 'transaction' THEN r.a_id ELSE r.b_id END
     WHERE (r.a_type = 'transaction' AND r.b_type = 'item' AND r.b_id = ?) OR (r.b_type = 'transaction' AND r.a_type = 'item' AND r.a_id = ?)
     ORDER BY t.date`,
    [itemId, itemId],
  );
  return rows
    .filter((r) => r.kind === "expense" || r.kind === "refund")
    .map((r) => ({ id: r.id, date: r.date, description: r.description, amount: r.kind === "refund" ? -Number(r.amount) : Number(r.amount) }));
}

/** "Comprados e não lidos": livros com compra ligada e leitura ainda não começada (ou pausada). */
export async function boughtNotRead(): Promise<{ id: string; title: string; cost: number }[]> {
  const books = (await listRecords()).filter((r) => (r.type === "book" || r.type === "article") && ["to_read", "paused"].includes(r.meta.reading));
  const out: { id: string; title: string; cost: number }[] = [];
  for (const b of books) {
    const p = await purchasesFor(b.id);
    if (p.length) out.push({ id: b.id, title: b.title, cost: p.reduce((a, x) => a + x.amount, 0) });
  }
  return out;
}

/* ───────────── Lectio → Anotação (concordância pessoal) ───────────── */

export const LECTIO_NOTEBOOK = "Lectio divina";

async function lectioNotebook(): Promise<string> {
  const all = [...(await listNotebooks()), ...(await listNotebooks({ archived: true }))];
  return all.find((n) => n.name === LECTIO_NOTEBOOK)?.id ?? createNotebook({ name: LECTIO_NOTEBOOK, description: "Uma página por lectio, com a referência no título." });
}

export interface LectioInput {
  reference: string;
  text: string;
  meditatio: string;
  oratio: string;
  actio: string;
}

/** Salva a lectio como página do caderno "Lectio divina" (título começa pela referência). */
export async function saveLectio(input: LectioInput, date: string): Promise<string> {
  const ref = input.reference.trim();
  if (!ref) throw new Error("Escreva a referência (ex.: Lc 14,15-24).");
  const quote = input.text.trim() ? input.text.trim().split("\n").map((l) => `> ${l}`).join("\n") : "";
  const sec = (h: string, t: string) => (t.trim() ? [`## ${h}`, "", t.trim(), ""] : []);
  const content = [
    `*${formatShortDate(date)}*`,
    "",
    ...(quote ? [quote, ""] : []),
    ...sec("Meditatio", input.meditatio),
    ...sec("Oratio", input.oratio),
    ...sec("Actio", input.actio),
  ].join("\n");
  const page = await createPage(await lectioNotebook(), { title: `${ref} · ${formatShortDate(date)}`, content: content.trim() });
  return page.id;
}

/** Páginas de lectio, para a concordância (título "Ref · data"). */
export async function lectioPages(): Promise<{ id: string; title: string; reference: string }[]> {
  const nb = (await listNotebooks()).find((n) => n.name === LECTIO_NOTEBOOK);
  if (!nb) return [];
  return (await listPages(nb.id)).map((p) => ({ id: p.id, title: p.title, reference: p.title.split(" · ")[0] ?? p.title }));
}
