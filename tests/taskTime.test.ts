import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as tasks from "../src/db/repositories/tasks";
import { dayOrder } from "../src/lib/dayOrder";
import type { AgendaEntry } from "../src/db/repositories/agenda";
import type { Deadline } from "../src/types/models";

beforeEach(async () => {
  await freshDb();
});

const D = "2026-11-04";

describe("horário das tarefas", () => {
  it("grava, valida e ordena o dia pelo horário (sem horário depois, concluídas no fim)", async () => {
    const semHora = await tasks.createTask({ title: "Sem hora", dueDate: D, priority: 3 });
    const tarde = await tasks.createTask({ title: "Tarde", dueDate: D, dueTime: "15:30" });
    const manha = await tasks.createTask({ title: "Manhã", dueDate: D });
    await tasks.updateTask(manha.id, { dueTime: "08:00" });
    const feita = await tasks.createTask({ title: "Feita", dueDate: D, dueTime: "07:00" });
    await tasks.setTaskDone(feita.id, true);

    expect((await tasks.getTask(tarde.id))!.dueTime).toBe("15:30");
    expect((await tasks.tasksOn(D)).map((t) => t.title)).toEqual(["Manhã", "Tarde", "Sem hora", "Feita"]);
    expect(semHora.dueTime).toBeNull();

    await expect(tasks.updateTask(tarde.id, { dueTime: "25:00" })).rejects.toThrow("Horário inválido");
    await expect(tasks.createTask({ title: "x", dueDate: D, dueTime: "9h" })).rejects.toThrow("Horário inválido");
  });

  it("mudar de dia mantém o horário; tirar a data o remove", async () => {
    const t = await tasks.createTask({ title: "Aula", dueDate: D, dueTime: "10:00" });
    await tasks.moveTask(t.id, "2026-11-05");
    expect((await tasks.getTask(t.id))!.dueTime).toBe("10:00");
    await tasks.moveTask(t.id, null);
    expect((await tasks.getTask(t.id))!.dueTime).toBeNull();
    await tasks.updateTask(t.id, { dueDate: D, dueTime: "11:00" });
    await tasks.updateTask(t.id, { dueDate: "" });
    expect(await tasks.getTask(t.id)).toMatchObject({ dueDate: null, dueTime: null });
    // Sem data, horário não é aceito na criação.
    expect((await tasks.createTask({ title: "Solta", dueTime: "09:00" })).dueTime).toBeNull();
  });

  it("a coluna do dia junta prazos, agenda e tarefas por horário", async () => {
    const a = await tasks.createTask({ title: "Estudar", dueDate: D, dueTime: "09:00" });
    const b = await tasks.createTask({ title: "Ligar", dueDate: D });
    const ts = await tasks.tasksOn(D);
    const deadline = { id: "d1", title: "Entrega", dueAt: `${D}T14:00`, doneAt: null } as Deadline;
    const rosario = { key: "r", time: "19:00", title: "Rosário" } as AgendaEntry;
    const revisao = { key: "c", time: null, title: "Revisão" } as AgendaEntry;
    const order = dayOrder([deadline], [rosario, revisao], ts).map((x) =>
      x.kind === "deadline" ? x.d.title : x.kind === "agenda" ? x.e.title : x.task.title,
    );
    expect(order).toEqual(["Estudar", "Entrega", "Rosário", "Revisão", "Ligar"]);
    expect([a.id, b.id]).toHaveLength(2);
  });
});
