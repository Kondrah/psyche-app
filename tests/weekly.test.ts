import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as wk from "../src/db/repositories/weekly";
import * as fin from "../src/db/repositories/finance";
import * as prayer from "../src/db/repositories/prayer";
import { addToInbox } from "../src/db/repositories/capture";
import { createDeadline } from "../src/db/repositories/deadlines";
import { recordSession, setStudyGoals, createSubject } from "../src/db/repositories/study";
import { getItem } from "../src/db/repositories/items";
import { addDays, today } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

describe("revisão semanal", () => {
  it("semana vazia: zeros, sem orçamento, sem perguntas", async () => {
    const w = await wk.weekReview(today());
    expect(w).toMatchObject({ inbox: 0, deadlines: [], budget: null, study: { minutes: 0, goal: null }, prayer: { done: 0, planned: 0 } });
    expect(await wk.getWeeklyPrompts()).toEqual([]);
  });

  it("conta Triagem, prazos da semana seguinte, orçamento, estudo e oração dos registros", async () => {
    const t = today();
    await addToInbox("ideia solta");
    await createDeadline({ title: "Entrega", dueAt: `${addDays(t, 3)}T10:00` });
    await createDeadline({ title: "Longe", dueAt: `${addDays(t, 20)}T10:00` });
    const acc = await fin.createAccount({ name: "Corrente" });
    const food = await fin.createFinCategory("expense", "Alimentação");
    await fin.setBudget(t.slice(0, 7), food, 10000);
    await fin.createTransaction({ kind: "expense", amount: 12500, date: t, description: "mercado", accountId: acc, categoryId: food });
    const s = await createSubject({ name: "Lógica" });
    const start = new Date(`${t}T08:00:00`);
    await recordSession({ subjectId: s, startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 90 * 60_000).toISOString(), durationSeconds: 90 * 60 });
    await setStudyGoals({ dailyMinutes: null, weeklyMinutes: 300 });
    const r = await prayer.createRoutine({ name: "Laudes", prayerRef: null, time: null, days: "1111111", reminder: false });
    await prayer.setRoutineDone(r, t, true);
    await prayer.setRoutineDone(r, addDays(t, -1), true);
    const i = await prayer.createIntention({ title: "Pela família" });
    await prayer.logIntentionPrayer(i, t);

    const w = await wk.weekReview(t);
    expect(w.inbox).toBe(1);
    expect(w.deadlines.map((d) => d.title)).toEqual(["Entrega"]);
    expect(w.budget).toMatchObject({ planned: 10000, spent: 12500, over: [{ name: "Alimentação" }] });
    expect(w.study).toEqual({ minutes: 90, goal: 300 });
    expect(w.prayer).toEqual({ done: 2, planned: 7, days: 2 });
    expect(w.intentions).toMatchObject({ open: 1, prayed: 1 });

    await wk.setWeeklyPrompts(["O que agradeço?", "", "O que mudar?", "Quarta", "Quinta"]);
    expect(await wk.getWeeklyPrompts()).toEqual(["O que agradeço?", "O que mudar?", "Quarta"]);
    const id = await wk.saveWeeklyReview(w, [{ prompt: "O que agradeço?", text: "a saúde" }, { prompt: "O que mudar?", text: "" }]);
    const item = (await getItem(id))!;
    expect(item.title).toMatch(/^Revisão da semana/);
    expect(item.content).toMatch(/## O que agradeço\?\n\na saúde/);
    expect(item.content).toMatch(/1 h 30 de estudo/);
    expect(item.content).not.toMatch(/O que mudar/);
  });
});
