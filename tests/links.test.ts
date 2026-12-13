import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as study from "../src/db/repositories/study";
import { createSessionNote, notesForSubject } from "../src/db/repositories/links";
import { listNotebooks, listPages } from "../src/db/repositories/notebooks";
import { getItem } from "../src/db/repositories/items";
import { Db } from "../src/db/client";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});

describe("sessão de estudo → nota", () => {
  it("cria a página no caderno da matéria (criando o caderno uma vez), com data, tópico e duração", async () => {
    const subj = await study.createSubject({ name: "Lógica" });
    const topic = await study.createTopic(subj, "Silogismos", "topic");
    const id = await study.recordSession({
      subjectId: subj,
      topicId: topic,
      startedAt: "2026-11-03T13:00:00.000Z",
      endedAt: "2026-11-03T14:00:00.000Z",
      durationSeconds: 3000,
    });
    const pageId = await createSessionNote(id);
    const page = (await getItem(pageId))!;
    expect(page.title).toMatch(/Silogismos/);
    expect(page.content).toMatch(/Duração:\*\* 50 min/);
    expect(page.content).toMatch(/Tópico:\*\* Silogismos/);
    const nb = (await listNotebooks()).filter((n) => n.name === "Lógica");
    expect(nb).toHaveLength(1);
    expect((await listPages(nb[0].id)).map((p) => p.id)).toEqual([pageId]);
    // Segunda sessão: mesmo caderno, nova página.
    const id2 = await study.recordSession({ subjectId: subj, startedAt: "2026-11-04T13:00:00.000Z", endedAt: "2026-11-04T13:30:00.000Z", durationSeconds: 1800 });
    await createSessionNote(id2);
    expect((await listNotebooks()).filter((n) => n.name === "Lógica")).toHaveLength(1);
    expect((await notesForSubject(subj)).length).toBe(2);
  });

  it("sem matéria: a página vai para as folhas soltas", async () => {
    const id = await study.recordSession({ subjectId: null, startedAt: "2026-11-03T13:00:00.000Z", endedAt: "2026-11-03T13:20:00.000Z", durationSeconds: 1200, goal: "ler o capítulo" });
    const pageId = await createSessionNote(id);
    expect((await listPages(null)).map((p) => p.id)).toContain(pageId);
  });
});

describe("registro de revisões para FSRS", () => {
  it("guarda estado, dias decorridos, intervalo agendado e vencimento anterior", async () => {
    const subj = await study.createSubject({ name: "Latim" });
    const card = await study.createCard({ subjectId: subj, front: "rosa", back: "rosae" });
    await study.reviewCard(card, 2, new Date("2026-11-03T12:00:00"));
    await study.reviewCard(card, 2, new Date("2026-11-04T12:00:00"));
    await study.reviewCard(card, 0, new Date("2026-11-08T12:00:00"));
    await study.reviewCard(card, 2, new Date("2026-11-09T12:00:00"));
    const rows = await db.select<{ state: string; elapsed_days: number; scheduled_days: number; grade: number }>(
      "SELECT state, elapsed_days, scheduled_days, grade FROM study_reviews WHERE card_id = ? ORDER BY reviewed_at",
      [card],
    );
    expect(rows.map((r) => [r.state, Number(r.elapsed_days), Number(r.scheduled_days), Number(r.grade)])).toEqual([
      ["new", 0, 0, 2],
      ["review", 1, 1, 2],
      ["review", 4, 3, 0],
      ["relearning", 1, 1, 2],
    ]);
  });
});

import * as kn from "../src/db/repositories/knowledge";
import { cardDraftFromRecord, createCardFromRecord, worksForSubject } from "../src/db/repositories/links";
import { linkEntities } from "../src/db/repositories/relations";

describe("Conhecimento → cartões e bibliografia", () => {
  it("rascunho de cartão por tipo, com link para a fonte; criar liga o registro à matéria", async () => {
    const subj = await study.createSubject({ name: "Metafísica" });
    const concept = await kn.createRecord("concept", { title: "Ato" });
    await kn.setMeta(concept.id, { fields: { definition: "Perfeição do ente." } });
    const d = (await cardDraftFromRecord(concept.id))!;
    expect(d.front).toBe("O que é Ato?");
    expect(d.back).toMatch(/^Perfeição do ente\.\n\nFonte: \[Ato\]\(#\/item\//);
    const quote = await kn.createRecord("quote", { title: "Citação" });
    await kn.setMeta(quote.id, { fields: { text: "Ens et unum convertuntur.", author: "Tomás de Aquino" } });
    expect(await cardDraftFromRecord(quote.id)).toMatchObject({ front: "Ens et unum convertuntur.", back: expect.stringMatching(/^Tomás de Aquino/) });
    await createCardFromRecord(concept.id, subj, d);
    expect((await study.listCards({ subjectId: subj })).map((c) => c.front)).toEqual(["O que é Ato?"]);
  });

  it("obras ligadas à matéria aparecem na bibliografia; conceitos não", async () => {
    const subj = await study.createSubject({ name: "Lógica" });
    const book = await kn.createRecord("book", { title: "Organon" });
    const concept = await kn.createRecord("concept", { title: "Silogismo" });
    await linkEntities({ type: "item", id: book.id }, { type: "subject", id: subj });
    await linkEntities({ type: "subject", id: subj }, { type: "item", id: concept.id });
    expect((await worksForSubject(subj)).map((w) => w.title)).toEqual(["Organon"]);
  });
});

import { boughtNotRead, MEMORIZE_SUBJECT, memorizePrayer, prayerVerses, purchasesFor } from "../src/db/repositories/links";
import * as fin from "../src/db/repositories/finance";
import { PRAYERS } from "../src/content/prayers";

describe("memorizar orações", () => {
  it("cartões verso a verso com a fonte, sem duplicar", async () => {
    const p = PRAYERS[0];
    const n = await memorizePrayer(p.key);
    expect(n).toBe(prayerVerses(p.text).length);
    expect(await memorizePrayer(p.key)).toBe(0);
    const subj = (await study.listSubjects()).find((s) => s.name === MEMORIZE_SUBJECT)!;
    const cards = await study.listCards({ subjectId: subj.id });
    expect(cards[0].front).toMatch(/como começa\?$/);
    expect(cards.every((c) => c.back.includes(`Fonte: ${p.source}`))).toBe(true);
  });
});

describe("o custo do saber", () => {
  it("soma compras ligadas (estorno desconta) e lista comprados e não lidos", async () => {
    const acc = await fin.createAccount({ name: "C" });
    const book = await kn.createRecord("book", { title: "Suma" });
    const [buy] = await fin.createTransaction({ kind: "expense", amount: 12000, date: "2026-11-01", description: "Livraria", accountId: acc });
    const [ref] = await fin.createTransaction({ kind: "refund", amount: 2000, date: "2026-11-02", description: "Desconto", accountId: acc });
    await linkEntities({ type: "item", id: book.id }, { type: "transaction", id: buy });
    await linkEntities({ type: "transaction", id: ref }, { type: "item", id: book.id });
    expect((await purchasesFor(book.id)).reduce((a, p) => a + p.amount, 0)).toBe(10000);
    expect(await boughtNotRead()).toEqual([{ id: book.id, title: "Suma", cost: 10000 }]);
    await kn.setMeta(book.id, { reading: "reading" });
    expect(await boughtNotRead()).toEqual([]);
  });
});
