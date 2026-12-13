import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { createTask, dueTaskReminders, getTask, markTaskNotified, moveTask, setTaskDone, taskReminderAt, updateTask } from "../src/db/repositories/tasks";

beforeEach(async () => {
  await freshDb();
});

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe("lembretes em tarefas (P2-01, v28)", () => {
  it("dispara na antecedência escolhida e só uma vez", async () => {
    const t = await createTask({ title: "Reunião", dueDate: "2026-11-16", dueTime: "14:30" });
    await updateTask(t.id, { remindMinutesBefore: 30 });
    expect(taskReminderAt((await getTask(t.id))!)).toBe(at(2026, 11, 16, 14, 0).getTime());
    expect(await dueTaskReminders(at(2026, 11, 16, 13, 59))).toHaveLength(0);
    expect((await dueTaskReminders(at(2026, 11, 16, 14, 0))).map((x) => x.id)).toEqual([t.id]);
    await markTaskNotified(t.id);
    expect(await dueTaskReminders(at(2026, 11, 16, 15, 0))).toHaveLength(0);
  });

  it("sem horário, conta a partir das 9h do dia", async () => {
    const t = await createTask({ title: "Pagar boleto", dueDate: "2026-11-16" });
    await updateTask(t.id, { remindMinutesBefore: 0 });
    expect(await dueTaskReminders(at(2026, 11, 16, 8, 59))).toHaveLength(0);
    expect(await dueTaskReminders(at(2026, 11, 16, 9, 0))).toHaveLength(1);
  });

  it("mudar a data rearma o aviso; tirar a data ou concluir cancela", async () => {
    const t = await createTask({ title: "Ligar", dueDate: "2026-11-16", dueTime: "10:00" });
    await updateTask(t.id, { remindMinutesBefore: 10 });
    await markTaskNotified(t.id);
    await moveTask(t.id, "2026-11-17");
    expect(await dueTaskReminders(at(2026, 11, 17, 9, 50))).toHaveLength(1);
    await setTaskDone(t.id, true);
    expect(await dueTaskReminders(at(2026, 11, 17, 9, 50))).toHaveLength(0);
    await setTaskDone(t.id, false);
    await updateTask(t.id, { dueDate: null });
    expect((await getTask(t.id))!.remindMinutesBefore).toBeNull();
    expect(await dueTaskReminders(at(2026, 12, 1))).toHaveLength(0);
  });

  it("a próxima ocorrência de uma tarefa recorrente herda o lembrete", async () => {
    const t = await createTask({ title: "Academia", dueDate: "2026-11-16", dueTime: "18:00" });
    await updateTask(t.id, { recurrence: "daily", remindMinutesBefore: 60 });
    await setTaskDone(t.id, true, "2026-11-16");
    expect((await dueTaskReminders(at(2026, 11, 17, 17, 0))).map((x) => x.title)).toEqual(["Academia"]);
  });

  it("recusa antecedência inválida", async () => {
    const t = await createTask({ title: "X", dueDate: "2026-11-16" });
    await expect(updateTask(t.id, { remindMinutesBefore: -5 })).rejects.toThrow();
  });
});
