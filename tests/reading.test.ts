import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as rd from "../src/db/repositories/reading";
import { createRecord, getMeta, setMeta } from "../src/db/repositories/knowledge";
import { finishForecast, pagesPerDay } from "../src/lib/reading";
import { diffDays } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

const at = (date: string, h: number) => new Date(`${date}T${String(h).padStart(2, "0")}:00:00`).toISOString();

describe("ritmo e previsão (só com dados reais)", () => {
  it("sem 2 dias de leitura não há ritmo nem previsão", () => {
    expect(pagesPerDay([], "2026-11-10")).toBeNull();
    expect(pagesPerDay([{ date: "2026-11-10", fromPage: 0, toPage: 40 }], "2026-11-10")).toBeNull();
    expect(finishForecast(10, 300, null, "2026-11-10")).toBeNull();
    expect(finishForecast(10, null, 20, "2026-11-10")).toBeNull();
  });

  it("páginas por dia corrido desde o primeiro dia lido; previsão arredonda para cima", () => {
    const s = [
      { date: "2026-11-01", fromPage: 0, toPage: 30 },
      { date: "2026-11-05", fromPage: 30, toPage: 50 },
    ];
    expect(pagesPerDay(s, "2026-11-10")).toBe(5); // 50 páginas em 10 dias
    expect(finishForecast(50, 300, 5, "2026-11-10")).toBe("2026-12-30");
    expect(finishForecast(300, 300, 5, "2026-11-10")).toBe("2026-11-10");
    expect(diffDays("2026-10-31", "2026-11-02")).toBe(2);
  });
});

describe("leituras", () => {
  it("fila ordenável, sessão avança a página e chegar ao fim conclui", async () => {
    const a = await createRecord("book", { title: "Confissões" });
    await setMeta(a.id, { fields: { author: "Santo Agostinho", pages: "120" } });
    const b = await createRecord("book", { title: "Suma" });
    expect((await rd.untrackedBooks()).map((x) => x.title)).toEqual(["Confissões", "Suma"]);

    await rd.enqueue(a.id);
    await rd.enqueue(b.id);
    await rd.moveInQueue(b.id, -1);
    expect((await rd.listReadingBooks()).map((x) => x.title)).toEqual(["Suma", "Confissões"]);
    expect((await rd.listReadingBooks()).find((x) => x.itemId === a.id)).toMatchObject({ totalPages: 120, author: "Santo Agostinho" });

    await rd.startReading(a.id, "2026-11-01");
    expect((await getMeta(a.id)).reading).toBe("reading");
    await rd.recordReading({ itemId: a.id, startedAt: at("2026-11-01", 9), endedAt: at("2026-11-01", 10), toPage: 40 });
    await expect(rd.recordReading({ itemId: a.id, startedAt: at("2026-11-02", 9), endedAt: at("2026-11-02", 10), toPage: 30 })).rejects.toThrow(/menor/);
    await expect(rd.recordReading({ itemId: a.id, startedAt: at("2026-11-02", 9), endedAt: at("2026-11-02", 10), toPage: 500 })).rejects.toThrow(/120/);
    await rd.recordReading({ itemId: a.id, startedAt: at("2026-11-02", 9), endedAt: at("2026-11-02", 9) , toPage: 120 });

    const book = (await rd.listReadingBooks()).find((x) => x.itemId === a.id)!;
    expect(book).toMatchObject({ currentPage: 120, finishedOn: "2026-11-02", queuePosition: null });
    expect((await getMeta(a.id)).reading).toBe("read");
    const sessions = await rd.readingSessions(a.id);
    expect(sessions.map((s) => [s.fromPage, s.toPage, s.seconds])).toEqual([
      [0, 40, 3600],
      [40, 120, 0],
    ]);
  });
});
