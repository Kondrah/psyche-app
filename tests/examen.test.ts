import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as ex from "../src/db/repositories/examen";
import * as fin from "../src/db/repositories/finance";
import * as prayer from "../src/db/repositories/prayer";
import * as tasks from "../src/db/repositories/tasks";
import { getDailyFocus } from "../src/db/repositories/settings";
import { getItem } from "../src/db/repositories/items";
import { addDays, today } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

describe("exame do dia", () => {
  it("dia vazio: nenhuma linha (sem cobrança); sem perguntas pré-definidas", async () => {
    expect(ex.summaryLines(await ex.daySummary(today()))).toEqual([]);
    expect(await ex.getExamenPrompts()).toEqual([]);
  });

  it("resume o dia a partir dos registros e salva no Diário com o foco de amanhã", async () => {
    const t = today();
    const acc = await fin.createAccount({ name: "Corrente" });
    await fin.createTransaction({ kind: "expense", amount: 3200, date: t, description: "almoço", accountId: acc });
    await fin.createTransaction({ kind: "transfer", amount: 50000, date: t, description: "reserva", accountId: acc, toAccountId: await fin.createAccount({ name: "Poupança" }) });
    const task = await tasks.createTask({ title: "x", dueDate: t });
    await tasks.setTaskDone(task.id, true);
    const r = await prayer.createRoutine({ name: "Laudes", prayerRef: null, time: null, days: "1111111", reminder: false });
    await prayer.setRoutineDone(r, t, true);
    const lines = ex.summaryLines(await ex.daySummary(t));
    expect(lines).toEqual(expect.arrayContaining(["1 tarefa concluída", "oração: 1 de 1 da rotina"]));
    expect(lines.some((l) => /R\$\s?32,00 em gastos/.test(l))).toBe(true); // transferência não é gasto

    await ex.setExamenPrompts(["  Gratidão ", "", "Rever o dia"]);
    expect(await ex.getExamenPrompts()).toEqual(["Gratidão", "Rever o dia"]);
    const id = await ex.saveExamen(t, [{ prompt: "Gratidão", text: "pela aula" }, { prompt: "Rever o dia", text: "" }], "terminar o capítulo", lines);
    const item = (await getItem(id))!;
    expect(item.content).toMatch(/## Gratidão\n\npela aula/);
    expect(item.content).not.toMatch(/Rever o dia/); // pergunta sem resposta não entra
    expect(await getDailyFocus(addDays(t, 1))).toBe("terminar o capítulo");
    expect(await ex.examenOf(t)).toBe(id);
  });
});
