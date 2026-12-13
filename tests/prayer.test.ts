import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as prayer from "../src/db/repositories/prayer";
import { rosarySteps } from "../src/content/rosary";
import { PRAYERS, prayerByKey, prayerOfTheDay } from "../src/content/prayers";

beforeEach(async () => {
  await freshDb();
});

describe("conteúdo", () => {
  it("o terço tem 5 dezenas de 10 Ave-Marias e todas as etapas apontam para orações existentes", () => {
    const steps = rosarySteps("gozosos");
    expect(steps.filter((s) => s.prayer === "ave-maria" && s.mystery !== null)).toHaveLength(50);
    expect(steps.filter((s) => s.prayer === "mystery")).toHaveLength(5);
    for (const s of steps) if (s.prayer !== "mystery") expect(prayerByKey(s.prayer)).toBeDefined();
    expect(steps.at(-1)!.prayer).toBe("salve-rainha");
  });
  it("toda oração embutida tem fonte e a oração do dia é estável", () => {
    expect(PRAYERS.every((p) => p.source.length > 10 && p.text.length > 20)).toBe(true);
    expect(prayerOfTheDay("2026-11-02").key).toBe(prayerOfTheDay("2026-11-02").key);
    expect(prayerOfTheDay("2026-11-02").key).not.toBe(prayerOfTheDay("2026-11-03").key);
  });
});

describe("intenções", () => {
  it("cria, registra oração uma vez por dia e marca como atendida", async () => {
    const id = await prayer.createIntention({ title: "Saúde da família" });
    expect(await prayer.logIntentionPrayer(id, "2026-11-02")).toBe(true);
    expect(await prayer.logIntentionPrayer(id, "2026-11-02")).toBe(false);
    await prayer.setIntentionStatus(id, "answered");
    const [i] = await prayer.listIntentions();
    expect(i.prayedCount).toBe(1);
    expect(i.status).toBe("answered");
    expect(i.closedAt).not.toBeNull();
  });
});

describe("rotina", () => {
  it("valida dias e horário e registra o feito", async () => {
    await expect(prayer.createRoutine({ name: "Terço", prayerRef: null, time: null, days: "0000000", reminder: false })).rejects.toThrow(/dia/);
    await expect(prayer.createRoutine({ name: "Terço", prayerRef: null, time: null, days: "1111111", reminder: true })).rejects.toThrow(/horário/);
    const id = await prayer.createRoutine({ name: "Oração da manhã", prayerRef: "builtin:angelus", time: "06:00", days: "0111110", reminder: true });
    // 2/nov/2026 é segunda-feira.
    const monday = new Date(2026, 10, 2, 6, 30);
    expect((await prayer.dueRoutineReminders(monday)).map((r) => r.id)).toEqual([id]);
    await prayer.markRoutineNotified([id], monday);
    expect(await prayer.dueRoutineReminders(monday)).toHaveLength(0);
    // Domingo não está previsto.
    expect(await prayer.dueRoutineReminders(new Date(2026, 10, 8, 6, 30))).toHaveLength(0);
    await prayer.setRoutineDone(id, "2026-11-02", true);
    expect((await prayer.routineLog("2026-11-01", "2026-11-03")).has(`${id}:2026-11-02`)).toBe(true);
  });
});

describe("diário e orações pessoais", () => {
  it("separa diário de orações pessoais e guarda a classificação", async () => {
    await prayer.createPrayerItem("journal", { title: "Retiro", category: "experiencia" });
    await prayer.createPrayerItem("prayer", { title: "Minha oração", category: "pessoais" });
    const j = await prayer.listPrayerItems("journal");
    expect(j.map((x) => [x.title, x.metaCategory])).toEqual([["Retiro", "experiencia"]]);
    expect((await prayer.listPrayerItems("prayer")).map((x) => x.title)).toEqual(["Minha oração"]);
  });
  it("notas litúrgicas: grava e apaga quando esvaziadas", async () => {
    await prayer.setLiturgyNote("2026-11-02", "Sb 3,1-9", "");
    expect((await prayer.getLiturgyNote("2026-11-02"))?.readings).toBe("Sb 3,1-9");
    await prayer.setLiturgyNote("2026-11-02", "", "");
    expect(await prayer.getLiturgyNote("2026-11-02")).toBeNull();
  });
});
