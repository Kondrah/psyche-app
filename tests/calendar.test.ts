import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { monthGrid, yearlyOccurrences } from "../src/lib/calendar";
import { CALENDAR_SOURCES, calendarBetween, DEFAULT_CALENDAR_SOURCES, deleteMark, saveMark } from "../src/db/repositories/calendar";
import { createDeadline, setDeadlineDone } from "../src/db/repositories/deadlines";
import { createTask } from "../src/db/repositories/tasks";
import * as fin from "../src/db/repositories/finance";
import { DEFAULT_PREFS, normalizePrefs } from "../src/state/prefs";

beforeEach(async () => {
  await freshDb();
});

describe("grade do mês", () => {
  it("começa no domingo e cobre o mês inteiro em semanas completas", () => {
    for (const m of ["2026-02", "2026-05", "2026-08", "2026-11", "2027-02", "2028-02"]) {
      const g = monthGrid(m);
      expect(g.length % 7).toBe(0);
      expect(new Date(`${g[0]}T12:00`).getDay()).toBe(0);
      expect(g.filter((d) => d.startsWith(m)).length).toBe(new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate());
      expect(new Set(g).size).toBe(g.length);
    }
    // Agosto de 2026 começa num sábado: seis semanas.
    expect(monthGrid("2026-08")).toHaveLength(42);
    // Fevereiro de 2026 começa num domingo e tem 28 dias: quatro semanas.
    expect(monthGrid("2026-02")).toHaveLength(28);
  });
});

describe("repetição anual", () => {
  it("nunca antes da primeira vez e nas viradas de ano", () => {
    expect(yearlyOccurrences("2020-01-02", "2026-12-27", "2027-01-30")).toEqual(["2027-01-02"]);
    expect(yearlyOccurrences("2027-06-10", "2026-06-01", "2026-06-30")).toEqual([]);
    expect(yearlyOccurrences("2026-06-10", "2026-06-01", "2028-06-30")).toEqual(["2026-06-10", "2027-06-10", "2028-06-10"]);
  });
  it("29 de fevereiro cai em 28 nos anos comuns", () => {
    expect(yearlyOccurrences("2024-02-29", "2026-02-01", "2026-03-07")).toEqual(["2026-02-28"]);
    expect(yearlyOccurrences("2024-02-29", "2028-02-01", "2028-03-07")).toEqual(["2028-02-29"]);
  });
});

describe("calendário", () => {
  it("marca, edita, repete e exclui datas", async () => {
    await expect(saveMark({ title: " ", date: "2026-11-30" })).rejects.toThrow();
    await expect(saveMark({ title: "x", date: "2026-02-30" })).rejects.toThrow(/inválida/);
    const id = await saveMark({ title: "Aniversário", date: "2020-11-30", yearly: true, color: "blue" });
    await saveMark({ title: "Viagem", date: "2026-11-30" });
    const list = async () => (await calendarBetween("2026-11-01", "2026-12-05", ["mark"])).map((e) => [e.date, e.title, e.detail]);
    expect(await list()).toEqual([
      ["2026-11-30", "Aniversário", "todo ano · 6 anos"],
      ["2026-11-30", "Viagem", ""],
    ]);
    await saveMark({ id, title: "Aniversário", date: "2020-12-01", yearly: false });
    expect(await list()).toEqual([["2026-11-30", "Viagem", ""]]);
    await deleteMark(id);
    expect(await calendarBetween("2020-01-01", "2020-12-31", ["mark"])).toEqual([]);
  });

  it("reúne prazos, contas a pagar e tarefas, conforme os filtros", async () => {
    const ref = "2026-11-24";
    await createDeadline({ title: "Entrega", dueAt: "2026-11-30T18:00" });
    const done = await createDeadline({ title: "Feito", dueAt: "2026-11-30T09:00" });
    await setDeadlineDone(done.id, true);
    await createDeadline({ title: "Fora", dueAt: "2026-12-06T00:00" });
    await createTask({ title: "Tarefa", dueDate: "2026-11-28" });
    const acc = await fin.createAccount({ name: "Corrente" });
    await fin.createTransaction({ kind: "expense", amount: 5000, date: "2026-11-27", description: "Luz", accountId: acc, status: "planned" });
    await fin.createTransaction({ kind: "income", amount: 9000, date: "2026-11-27", description: "Salário", accountId: acc, status: "planned" });
    await saveMark({ title: "Festa", date: "2026-11-30" });

    const all = await calendarBetween("2026-11-01", "2026-12-05", CALENDAR_SOURCES, ref);
    expect(all.map((e) => [e.date, e.source, e.title, e.done])).toEqual([
      ["2026-11-27", "bill", "Luz", false],
      ["2026-11-28", "task", "Tarefa", false],
      ["2026-11-30", "mark", "Festa", false],
      ["2026-11-30", "deadline", "Entrega", false],
      ["2026-11-30", "deadline", "Feito", true],
    ]);
    expect((await calendarBetween("2026-11-01", "2026-12-05", DEFAULT_CALENDAR_SOURCES, ref)).some((e) => e.source === "task")).toBe(false);
    expect(await calendarBetween("2026-11-01", "2026-12-05", [], ref)).toEqual([]);
  });

  it("a área nova entra nas preferências já salvas", () => {
    const old = DEFAULT_PREFS.areaOrder.filter((k) => k !== "calendario");
    expect(normalizePrefs({ areaOrder: old }).areaOrder).toContain("calendario");
  });
});
