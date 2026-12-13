import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { timelineBetween } from "../src/db/repositories/timeline";
import * as fin from "../src/db/repositories/finance";
import * as prayer from "../src/db/repositories/prayer";
import * as rd from "../src/db/repositories/reading";
import { createRecord } from "../src/db/repositories/knowledge";
import { createSubject, recordSession } from "../src/db/repositories/study";

beforeEach(async () => {
  await freshDb();
});

describe("linha da vida", () => {
  it("cruza as áreas por data, só com registros reais", async () => {
    const acc = await fin.createAccount({ name: "Corrente" });
    await fin.createTransaction({ kind: "expense", amount: 120000, date: "2026-12-03", description: "notebook", accountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 1500, date: "2026-12-03", description: "café", accountId: acc });
    const book = await createRecord("book", { title: "Confissões" });
    await rd.startReading(book.id, "2026-12-01");
    await rd.finishReading(book.id, "2026-12-05");
    const s = await createSubject({ name: "Latim" });
    const st = new Date("2026-12-02T08:00:00");
    await recordSession({ subjectId: s, startedAt: st.toISOString(), endedAt: new Date(st.getTime() + 3600_000).toISOString(), durationSeconds: 3600 });
    const it = await prayer.createIntention({ title: "Saúde da avó" });
    await prayer.setIntentionStatus(it, "answered");

    const ev = await timelineBetween("2026-12-01", "2026-12-10", { bigExpense: 30000 });
    const pick = ev.filter((e) => e.area !== "notes" && e.area !== "prayer").map((e) => [e.date, e.area, e.title]);
    expect(pick).toEqual([
      ["2026-12-02", "study", "Estudo: 1 h"],
      ["2026-12-03", "money", expect.stringMatching(/1\.200,00 · notebook/)],
      ["2026-12-05", "reading", "Leitura terminada: Confissões"],
      ["2026-12-08", "liturgy", expect.stringMatching(/Imaculada Conceição/)],
    ]);
    // Intenção atendida hoje (fora do intervalo de dezembro de 2026 neste teste).
    expect(ev.some((e) => e.area === "prayer")).toBe(false);
  });
});
