import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { agendaBetween } from "../src/db/repositories/agenda";
import * as fin from "../src/db/repositories/finance";
import * as prayer from "../src/db/repositories/prayer";
import * as study from "../src/db/repositories/study";
import { addDays, today as todayLocal } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

// 2026-11-02 é segunda-feira.
const REF = "2026-11-02";

describe("agenda integrada", () => {
  it("vazia num app sem dados (nada é inventado)", async () => {
    expect(await agendaBetween(REF, "2026-11-08", { ref: REF })).toEqual([]);
  });

  it("sessão planejada aparece; a que gerou tarefa não aparece de novo", async () => {
    const subj = await study.createSubject({ name: "Lógica" });
    await study.planSession({ subjectId: subj, date: "2026-11-03", plannedMinutes: 50, goal: "silogismos" });
    await study.planSession({ subjectId: subj, date: "2026-11-04", createTask: true });
    const a = await agendaBetween(REF, "2026-11-08", { ref: REF, sources: ["study"] });
    expect(a.map((e) => [e.date, e.title, e.detail])).toEqual([["2026-11-03", "Lógica: silogismos", "sessão planejada · 50 min"]]);
  });

  it("revisões vencidas entram só no dia de referência e seguem a fila (sem matéria arquivada)", async () => {
    // Cartões novos vencem no dia em que são criados (a data real de hoje).
    const t = todayLocal();
    const subj = await study.createSubject({ name: "Latim" });
    const old = await study.createSubject({ name: "Arquivada" });
    await study.createCard({ subjectId: subj, front: "rosa", back: "rosa, rosae" });
    await study.createCard({ subjectId: subj, front: "dominus", back: "dominus, domini" });
    await study.createCard({ subjectId: old, front: "x", back: "y" });
    await study.setSubjectArchived(old, true);
    const day = await agendaBetween(t, t, { ref: t, sources: ["review"] });
    expect(day.map((e) => e.title)).toEqual(["2 cartões para revisar"]);
    expect(await agendaBetween(addDays(t, 1), addDays(t, 7), { ref: t, sources: ["review"] })).toEqual([]);
  });

  it("contas previstas e faturas: no intervalo, e as atrasadas só quando pedidas", async () => {
    const acc = await fin.createAccount({ name: "Corrente" });
    const card = await fin.createCard({ name: "Visa", closingDay: 3, dueDay: 10, paymentAccountId: acc });
    await fin.createTransaction({ kind: "expense", status: "planned", amount: 12000, date: "2026-11-05", description: "Luz", accountId: acc });
    await fin.createTransaction({ kind: "expense", status: "planned", amount: 8000, date: "2026-10-28", description: "Água", accountId: acc });
    await fin.createTransaction({ kind: "income", status: "planned", amount: 300000, date: "2026-11-06", description: "Salário", accountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 4500, date: "2026-10-20", description: "Livro", cardId: card });

    const week = await agendaBetween(REF, "2026-11-15", { ref: REF, sources: ["finance"] });
    expect(week.map((e) => [e.date, e.title, e.direction])).toEqual([
      ["2026-11-05", "Luz", "out"],
      ["2026-11-06", "Salário", "in"],
      ["2026-11-10", "Fatura Visa", "out"],
    ]);
    expect(week[2].detail).toMatch(/a pagar · R\$\s?45,00/);

    const withLate = await agendaBetween(REF, REF, { ref: REF, overdue: true, sources: ["finance"] });
    expect(withLate.map((e) => [e.title, e.overdue])).toEqual([["Água", true]]);
  });

  it("rotinas de oração seguem os dias previstos e mostram o que já foi feito", async () => {
    const id = await prayer.createRoutine({ name: "Laudes", prayerRef: null, time: "06:30", days: "0111110", reminder: false });
    await prayer.createRoutine({ name: "Terço", prayerRef: null, time: null, days: "1000001", reminder: false });
    await prayer.setRoutineDone(id, REF, true);
    const a = await agendaBetween(REF, "2026-11-08", { ref: REF, sources: ["prayer"] });
    // Laudes de segunda a sexta (5), Terço sábado e domingo (2).
    expect(a.filter((e) => e.title === "Laudes")).toHaveLength(5);
    expect(a.filter((e) => e.title === "Terço").map((e) => e.date)).toEqual(["2026-11-07", "2026-11-08"]);
    expect(a.find((e) => e.date === REF)).toMatchObject({ title: "Laudes", time: "06:30", done: true, routineId: id });
    expect(a.find((e) => e.date === "2026-11-03")!.done).toBe(false);
  });

  it("ordena por data e horário entre fontes diferentes", async () => {
    const subj = await study.createSubject({ name: "Grego" });
    await study.planSession({ subjectId: subj, date: REF });
    await prayer.createRoutine({ name: "Vésperas", prayerRef: null, time: "18:00", days: "1111111", reminder: false });
    await prayer.createRoutine({ name: "Laudes", prayerRef: null, time: "06:30", days: "1111111", reminder: false });
    const a = await agendaBetween(REF, REF, { ref: REF });
    expect(a.map((e) => e.title)).toEqual(["Laudes", "Vésperas", "Grego"]);
  });
});
