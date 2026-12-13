import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { yearBook } from "../src/db/repositories/yearbook";
import { createPurpose, setPurposeDone } from "../src/db/repositories/seasons";
import { createPrayerItem } from "../src/db/repositories/prayer";
import { createRecord, setMeta } from "../src/db/repositories/knowledge";
import * as rd from "../src/db/repositories/reading";
import { getDb } from "../src/db/client";

beforeEach(async () => {
  await freshDb();
});

describe("Livro do Ano Litúrgico", () => {
  it("reúne tempos, propósitos, leituras, florilégio e diário do ano (Advento a Cristo Rei)", async () => {
    const year = 2027; // Advento de 2026 (29/11) a 27/11/2027
    const p = await createPurpose({ year, period: "advent", kind: "free", text: "Confissão semanal" });
    await setPurposeDone(p, true);
    const book = await createRecord("book", { title: "Confissões" });
    await setMeta(book.id, { fields: { author: "Agostinho" } });
    await rd.startReading(book.id, "2027-01-01");
    await rd.finishReading(book.id, "2027-02-10");
    const before = await createPrayerItem("journal", { title: "Antes", content: "x", category: "diário" });
    const inside = await createPrayerItem("journal", { title: "Natal", content: "Noite de paz.", category: "diário" });
    await getDb().execute("UPDATE items SET created_at = ? WHERE id = ?", ["2026-11-20T12:00:00.000Z", before.id]);
    await getDb().execute("UPDATE items SET created_at = ? WHERE id = ?", ["2026-12-25T12:00:00.000Z", inside.id]);

    const b = await yearBook(year);
    expect([b.from, b.to]).toEqual(["2026-11-29", "2027-11-27"]);
    expect(b.seasons.map((s) => s.key)).toEqual(["advent", "christmas", "ordinary1", "lent", "triduum", "easter", "ordinary2"]);
    expect(b.purposes).toMatchObject([{ period: "advent", items: [{ text: "Confissão semanal", done: true }] }]);
    expect(b.readings).toEqual([{ title: "Confissões", author: "Agostinho", finishedOn: "2027-02-10" }]);
    expect(b.journal.map((j) => j.title)).toEqual(["Natal"]);
  });
});
