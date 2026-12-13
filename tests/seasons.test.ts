import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { liturgicalYearOf, seasonPeriods } from "../src/lib/seasons";
import { seasonReport } from "../src/db/repositories/seasons";
import * as study from "../src/db/repositories/study";
import * as fin from "../src/db/repositories/finance";

describe("períodos do ano litúrgico", () => {
  it("2027 (Advento de 2026 em diante), contíguos e sem buracos", () => {
    const p = seasonPeriods(2027);
    expect(p[0]).toMatchObject({ key: "advent", from: "2026-11-29", to: "2026-12-24" });
    expect(p.find((x) => x.key === "lent")).toMatchObject({ from: "2027-02-10", to: "2027-03-24" });
    expect(p.find((x) => x.key === "easter")).toMatchObject({ from: "2027-03-28", to: "2027-05-16" });
    expect(p[p.length - 1].to).toBe("2027-11-27");
    for (let i = 1; i < p.length; i++) {
      const prevEnd = new Date(`${p[i - 1].to}T12:00`);
      prevEnd.setDate(prevEnd.getDate() + 1);
      expect(prevEnd.toISOString().slice(0, 10)).toBe(p[i].from);
    }
    expect(liturgicalYearOf("2026-11-28")).toBe(2026);
    expect(liturgicalYearOf("2026-11-29")).toBe(2027);
  });
});

describe("relatório por tempo", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("soma estudo e gastos no tempo certo", async () => {
    const subj = await study.createSubject({ name: "Latim" });
    await study.recordSession({ subjectId: subj, startedAt: "2026-12-01T12:00:00", endedAt: "2026-12-01T13:00:00", durationSeconds: 3600 });
    const acc = await fin.createAccount({ name: "C" });
    await fin.createTransaction({ kind: "expense", amount: 5000, date: "2027-03-01", description: "x", accountId: acc });
    const r = await seasonReport(2027);
    expect(r.find((x) => x.key === "advent")!.studyMinutes).toBe(60);
    expect(r.find((x) => x.key === "lent")!.spent).toBe(5000);
    expect(r.find((x) => x.key === "easter")!.spent).toBe(0);
  });
});

import * as seasons from "../src/db/repositories/seasons";
import * as prayer from "../src/db/repositories/prayer";

describe("propósitos de tempo litúrgico", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("medem estudo, oração e esmola dentro do tempo; o livre é marcado à mão", async () => {
    const subj = await study.createSubject({ name: "Grego" });
    await study.recordSession({ subjectId: subj, startedAt: "2026-12-02T12:00:00", endedAt: "2026-12-02T14:00:00", durationSeconds: 7200 });
    await study.recordSession({ subjectId: subj, startedAt: "2027-01-20T12:00:00", endedAt: "2027-01-20T13:00:00", durationSeconds: 3600 }); // fora do Advento
    const r = await prayer.createRoutine({ name: "Laudes", prayerRef: null, time: null, days: "1111111", reminder: false });
    await prayer.setRoutineDone(r, "2026-12-03", true);
    const acc = await fin.createAccount({ name: "C" });
    const [cat] = await fin.listFinCategories("expense");
    await fin.createTransaction({ kind: "expense", amount: 5000, date: "2026-12-10", description: "paróquia", accountId: acc, categoryId: cat.id });

    await seasons.createPurpose({ year: 2027, period: "advent", kind: "study", text: "ler Marcos", target: 600 });
    await seasons.createPurpose({ year: 2027, period: "advent", kind: "prayer", text: "Laudes", target: 20 });
    await seasons.createPurpose({ year: 2027, period: "advent", kind: "alms", text: "doar", target: 10000, categoryId: cat.id });
    const free = await seasons.createPurpose({ year: 2027, period: "advent", kind: "free", text: "jejum às sextas" });
    await seasons.setPurposeDone(free, true);
    const list = await seasons.listPurposes(2027, "advent");
    expect(list.map((p) => [p.kind, p.progress, p.target, p.done])).toEqual([
      ["study", 120, 600, false],
      ["prayer", 1, 20, false],
      ["alms", 5000, 10000, false],
      ["free", 0, null, true],
    ]);
    await expect(seasons.createPurpose({ year: 2027, period: "lent", kind: "study", text: "x", target: 0 })).rejects.toThrow(/meta/);
    await expect(seasons.createPurpose({ year: 2027, period: "lent", kind: "alms", text: "x", target: 100 })).rejects.toThrow(/categoria/);
  });
});

describe("mapa de constância", () => {
  it("um dia por quadrado: oração, estudo e escrita contados dos registros", async () => {
    await freshDb();
    const { constancy } = await import("../src/db/repositories/seasons");
    const prayer = await import("../src/db/repositories/prayer");
    const study = await import("../src/db/repositories/study");
    const nb = await import("../src/db/repositories/notebooks");
    const r = await prayer.createRoutine({ name: "Laudes", prayerRef: null, time: null, days: "1111111", reminder: false });
    await prayer.setRoutineDone(r, "2026-12-01", true);
    const s = await study.createSubject({ name: "Grego" });
    const st = new Date("2026-12-02T09:00:00");
    await study.recordSession({ subjectId: s, startedAt: st.toISOString(), endedAt: new Date(st.getTime() + 1800_000).toISOString(), durationSeconds: 1800 });
    const page = await nb.createPage(null, { title: "x" });
    await nb.savePageEdits(page.id, { content: "palavras novas aqui" }, new Date("2026-12-02T20:00:00"));
    const days = await constancy("2026-12-01", "2026-12-03");
    expect(days.map((d) => [d.date, d.prayer, d.study, d.writing])).toEqual([
      ["2026-12-01", true, false, false],
      ["2026-12-02", false, true, true],
      ["2026-12-03", false, false, false],
    ]);
  });
});
