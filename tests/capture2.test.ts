import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { parseCapture } from "../src/lib/capture";
import { capture } from "../src/db/repositories/capture";
import { getTask } from "../src/db/repositories/tasks";
import { createProject } from "../src/db/repositories/projects";
import { digestDue, eveningText, morningText } from "../src/lib/digest";
import { addStep, createTask, deleteTask, listSteps, setStepDone, setTaskDone } from "../src/db/repositories/tasks";
import { getDb } from "../src/db/client";

const REF = "2026-11-15"; // domingo

describe("captura mais esperta (P2-18)", () => {
  it("horário", () => {
    expect(parseCapture("dentista sex às 15h", REF)).toMatchObject({ kind: "task", date: "2026-11-20", time: "15:00", title: "dentista" });
    expect(parseCapture("reunião amanhã 9h30", REF)).toMatchObject({ date: "2026-11-16", time: "09:30" });
    expect(parseCapture("ligar 18:00", REF)).toMatchObject({ kind: "task", date: REF, time: "18:00" });
  });
  it("duração ou número solto não vira horário", () => {
    expect(parseCapture("estudar 1h amanhã", REF)).toMatchObject({ time: null, title: "estudar 1h" });
    expect(parseCapture("ler capítulo 3", REF)).toMatchObject({ kind: "inbox", time: null });
  });
  it("repetição", () => {
    expect(parseCapture("academia todo dia 18h", REF)).toMatchObject({ kind: "task", recurrence: "daily", date: REF, time: "18:00", title: "academia" });
    expect(parseCapture("aula de latim toda segunda", REF)).toMatchObject({ recurrence: "weekly", date: "2026-11-16", title: "aula de latim" });
    expect(parseCapture("missa todos os domingos às 10h", REF)).toMatchObject({ recurrence: "weekly", date: REF, time: "10:00", title: "missa" });
    expect(parseCapture("conferir extrato todo mês", REF)).toMatchObject({ recurrence: "monthly" });
    expect(parseCapture("responder e-mails dias úteis", REF)).toMatchObject({ recurrence: "weekdays" });
  });
  it("projeto com @ e o que já existia continua igual", () => {
    expect(parseCapture("ler Kripke @monografia", REF)).toMatchObject({ kind: "task", project: "monografia", date: null });
    expect(parseCapture("café 12,50 #mercado", REF)).toMatchObject({ kind: "expense", amount: 1250, time: null });
    expect(parseCapture("+ bolsa 300,00", REF)).toMatchObject({ kind: "income" });
    expect(parseCapture("? o que é tautologia às vezes", REF)).toMatchObject({ kind: "question" });
  });

  describe("gravação", () => {
    beforeEach(async () => {
      await freshDb();
    });
    it("cria tarefa com horário, repetição e projeto", async () => {
      const pid = await createProject({ title: "Monografia de fim de curso" });
      const saved = await capture("ler Kripke @monografia toda sexta às 14h", REF);
      const t = (await getTask(saved.id))!;
      expect([t.dueDate, t.dueTime, t.recurrence, t.projectId]).toEqual(["2026-11-20", "14:00", "weekly", pid]);
      expect(saved.label).toContain("Monografia de fim de curso");
    });
  });
});

describe("resumo do dia (P2-02)", () => {
  it("monta o texto só com o que existe", () => {
    expect(morningText({ tasks: 0, overdueTasks: 0, overdueDeadlines: 0, cards: 0, routines: 0 })).toBeNull();
    const t = morningText({ tasks: 4, overdueTasks: 1, overdueDeadlines: 1, cards: 3, routines: 0, first: { time: "07:00", title: "Laudes" } })!;
    expect(t.body).toBe("Primeiro: 07:00 Laudes. 4 tarefas · 1 atrasada · 1 prazo vencido · 3 cartões para revisar");
    expect(eveningText(2).body).toContain("2 tarefas ficaram");
  });
  it("uma vez por dia, a partir do horário", () => {
    const cfg = { enabled: true, time: "07:00" };
    expect(digestDue(cfg, new Date(2026, 10, 15, 6, 59), null, REF)).toBe(false);
    expect(digestDue(cfg, new Date(2026, 10, 15, 7, 0), null, REF)).toBe(true);
    expect(digestDue(cfg, new Date(2026, 10, 15, 13, 0), REF, REF)).toBe(false);
    expect(digestDue({ ...cfg, enabled: false }, new Date(2026, 10, 15, 8, 0), null, REF)).toBe(false);
  });
});

describe("etapas das tarefas (P2-03)", () => {
  beforeEach(async () => {
    await freshDb();
  });
  it("contam na tarefa, repetem na próxima ocorrência e saem com ela", async () => {
    const t = await createTask({ title: "Checklist da semana", dueDate: REF, recurrence: "weekly" });
    const a = await addStep(t.id, "Revisar agenda");
    await addStep(t.id, "Pagar contas");
    await setStepDone(a, true);
    expect((await getTask(t.id))!).toMatchObject({ stepsTotal: 2, stepsDone: 1 });
    await setTaskDone(t.id, true, REF);
    const [next] = await getDb().select<{ id: string }>("SELECT id FROM tasks WHERE id <> ?", [t.id]);
    const steps = await listSteps(next.id);
    expect(steps.map((s) => [s.title, s.doneAt])).toEqual([
      ["Revisar agenda", null],
      ["Pagar contas", null],
    ]);
    await deleteTask(t.id);
    expect(await listSteps(t.id)).toEqual([]);
  });
});
