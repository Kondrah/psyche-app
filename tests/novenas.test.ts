import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as nv from "../src/db/repositories/novenas";
import { addDays } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

describe("novenas", () => {
  it("dia da novena: 1 a 9 a partir do início, null fora", () => {
    expect(nv.novenaDay("2026-11-28", "2026-11-28")).toBe(1);
    expect(nv.novenaDay("2026-11-28", "2026-12-06")).toBe(9);
    expect(nv.novenaDay("2026-11-28", "2026-12-07")).toBeNull();
    expect(nv.novenaDay("2026-11-28", "2026-11-27")).toBeNull();
    expect(nv.novenaEnd("2026-11-28")).toBe("2026-12-06");
  });

  it("exige oração do acervo ou texto colado; acompanha os dias e entra na folha do dia", async () => {
    await expect(nv.createNovena({ title: "X", startDate: "2026-11-28" })).rejects.toThrow(/acervo ou cole/);
    await expect(nv.createNovena({ title: "X", prayerRef: "builtin:nao-existe", startDate: "2026-11-28" })).rejects.toThrow(/não encontrada/);
    const a = await nv.createNovena({ title: "Novena da Imaculada", prayerRef: "builtin:ave-maria", startDate: "2026-11-29", reminderTime: "20:00" });
    const b = await nv.createNovena({ title: "Pela família", text: "Texto que eu colei.", startDate: "2026-12-10" });
    expect((await nv.prayerText("builtin:ave-maria"))?.source).toBeTruthy();
    expect(await nv.prayerText(null, "Texto que eu colei.")).toEqual({ text: "Texto que eu colei.", source: "Texto colado por você" });

    expect((await nv.novenasOn("2026-12-01")).map((n) => [n.id, n.day])).toEqual([[a, 3]]);
    await nv.setNovenaDay(a, 3, true, "2026-12-01");
    await expect(nv.setNovenaDay(a, 10, true)).rejects.toThrow();
    expect((await nv.listNovenas()).find((n) => n.id === a)?.doneDays).toEqual([3]);

    // Lembrete: só no horário, só se o dia não foi rezado, uma vez por dia.
    const at = (d: string, h: string) => new Date(`${d}T${h}:00`);
    expect(await nv.dueNovenaReminders(at("2026-12-02", "19:59"))).toEqual([]);
    expect((await nv.dueNovenaReminders(at("2026-12-02", "20:05"))).map((n) => n.day)).toEqual([4]);
    await nv.markNovenaNotified([a], at("2026-12-02", "20:05"));
    expect(await nv.dueNovenaReminders(at("2026-12-02", "20:10"))).toEqual([]);
    expect(await nv.dueNovenaReminders(at("2026-12-01", "20:05"))).toEqual([]); // dia 3 já rezado

    await nv.deleteNovena(b);
    expect((await nv.listNovenas()).map((n) => n.id)).toEqual([a]);
    expect(addDays("2026-11-29", 8)).toBe(nv.novenaEnd("2026-11-29"));
  });
});
