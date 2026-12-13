import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { fsrsNext, replay } from "../src/lib/fsrs";
import { NEW_CARD, schedule, Grade } from "../src/lib/srs";
import * as st from "../src/db/repositories/study";
import { getDb } from "../src/db/client";

beforeEach(async () => {
  await freshDb();
});

const day = (d: string) => new Date(`${d}T10:00:00`);

describe("FSRS × SM-2", () => {
  it("FSRS é determinístico e em dias inteiros", () => {
    const a = fsrsNext(null, 2, day("2026-11-01"));
    const b = fsrsNext(null, 2, day("2026-11-01"));
    expect(a).toEqual(b);
    expect(Number.isInteger(a.scheduledDays) && a.scheduledDays >= 1).toBe(true);
  });

  it("com o mesmo histórico, os dois crescem com Bom e recuam com Errei, mas com intervalos diferentes", () => {
    const grades: Grade[] = [2, 2, 2, 0, 2, 3];
    let sm = NEW_CARD;
    let f = null as ReturnType<typeof fsrsNext> | null;
    let t = day("2026-11-01");
    const smI: number[] = [];
    const fI: number[] = [];
    for (const g of grades) {
      sm = schedule(sm, g);
      f = fsrsNext(f, g, t);
      smI.push(sm.interval);
      fI.push(f.scheduledDays);
      t = new Date(t.getTime() + f.scheduledDays * 86_400_000);
    }
    expect(smI[2]).toBeGreaterThan(smI[1]);
    expect(fI[2]).toBeGreaterThan(fI[1]);
    expect(smI[3]).toBe(1); // Errei volta para amanhã no SM-2
    expect(fI[3]).toBeLessThan(fI[2]); // e encurta no FSRS
    expect(fI).not.toEqual(smI);
  });

  it("refazer o histórico dá o mesmo estado que revisar passo a passo", async () => {
    const s = await st.createSubject({ name: "Latim" });
    const id = await st.createCard({ subjectId: s, front: "rosa", back: "rosa, rosae" });
    for (const [d, g] of [["2026-11-01", 2], ["2026-11-02", 2], ["2026-11-06", 0], ["2026-11-07", 3]] as const) await st.reviewCard(id, g, day(d), undefined, "fsrs");
    const [row] = await getDb().select<{ fsrs: string; due_date: string; ease: number; interval_days: number }>("SELECT fsrs, due_date, ease, interval_days FROM study_cards WHERE id = ?", [id]);
    const hist = (await getDb().select<{ reviewed_at: string; grade: number }>("SELECT reviewed_at, grade FROM study_reviews WHERE card_id = ? ORDER BY reviewed_at", [id])).map((r) => ({ reviewedAt: r.reviewed_at, grade: r.grade as Grade }));
    const r = replay(hist);
    expect(JSON.parse(row.fsrs)).toEqual(r.fsrs);
    expect([row.ease, row.interval_days]).toEqual([r.sm2.ease, r.sm2.interval]);

    // Trocar para SM-2 põe a data pelo SM-2; voltar ao FSRS, pelo FSRS. Nada se perde.
    expect(await st.setAlgorithm("sm2")).toBe(1);
    expect((await getDb().select<{ due_date: string }>("SELECT due_date FROM study_cards"))[0].due_date).toBe(r.sm2.due);
    expect(await st.getAlgorithm()).toBe("sm2");
    await st.setAlgorithm("fsrs");
    expect((await getDb().select<{ due_date: string }>("SELECT due_date FROM study_cards"))[0].due_date).toBe(row.due_date);
  });
});
