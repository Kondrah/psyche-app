import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as rule from "../src/db/repositories/rule";
import { blockMinutes, blocksOn, overlapMinutes, plannedByKind, RuleBlock } from "../src/lib/rule";
import { createSubject, recordSession } from "../src/db/repositories/study";
import { createRoutine, setRoutineDone } from "../src/db/repositories/prayer";
import { createTask, setTaskDone } from "../src/db/repositories/tasks";
import { today } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

const B = (p: Partial<RuleBlock>): RuleBlock => ({ id: "x", kind: "study", label: "", start: "08:00", end: "10:00", days: "1111111", ...p });

describe("regra de vida — contas", () => {
  it("duração, inclusive passando da meia-noite", () => {
    expect(blockMinutes(B({}))).toBe(120);
    expect(blockMinutes(B({ start: "22:30", end: "06:00" }))).toBe(450);
  });

  it("blocos do dia pela semana e planejado por tipo", () => {
    const blocks = [B({ id: "a" }), B({ id: "b", kind: "prayer", start: "06:30", end: "07:00", days: "1000000" })];
    expect(blocksOn(blocks, "2026-11-01").map((b) => b.id)).toEqual(["b", "a"]); // domingo
    expect(blocksOn(blocks, "2026-11-02").map((b) => b.id)).toEqual(["a"]);
    expect(plannedByKind(blocks, ["2026-11-01", "2026-11-02"])).toMatchObject({ study: 240, prayer: 30, work: 0 });
  });

  it("sobreposição de uma sessão real com o bloco", () => {
    const iso = (h: string) => new Date(`2026-11-02T${h}:00`).toISOString();
    expect(overlapMinutes(B({}), "2026-11-02", iso("09:30"), iso("11:00"))).toBe(30);
    expect(overlapMinutes(B({}), "2026-11-02", iso("11:00"), iso("12:00"))).toBe(0);
  });
});

describe("regra de vida — dados", () => {
  it("valida e guarda blocos; o vivido vem do cronômetro, da rotina e das tarefas", async () => {
    await expect(rule.saveBlock({ kind: "study", label: "", start: "8:00", end: "10:00", days: "1111111" })).rejects.toThrow(/Horário/);
    await expect(rule.saveBlock({ kind: "study", label: "", start: "08:00", end: "10:00", days: "0000000" })).rejects.toThrow(/dia/);
    const id = await rule.saveBlock({ kind: "study", label: "Manhã de estudo", start: "08:00", end: "10:00", days: "1111111" });
    await rule.saveBlock({ id, kind: "study", label: "Estudo", start: "08:00", end: "11:00", days: "1111111" });
    expect(await rule.listBlocks()).toMatchObject([{ label: "Estudo", end: "11:00" }]);

    const t = today();
    const s = await createSubject({ name: "Latim" });
    const start = new Date(`${t}T08:15:00`);
    await recordSession({ subjectId: s, startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 45 * 60_000).toISOString(), durationSeconds: 45 * 60 });
    const r = await createRoutine({ name: "Laudes", prayerRef: null, time: "07:00", days: "1111111", reminder: false });
    await setRoutineDone(r, t, true);
    const task = await createTask({ title: "Relatório" });
    await setTaskDone(task.id, true);

    const lived = await rule.livedOn(t);
    expect(lived.study).toMatchObject([{ minutes: 45, subject: "Latim" }]);
    expect(lived.prayers).toEqual([{ name: "Laudes", time: "07:00" }]);
    expect(lived.tasks.map((x) => x.title)).toEqual(["Relatório"]);
    await rule.deleteBlock(id);
    expect(await rule.listBlocks()).toEqual([]);
  });
});
