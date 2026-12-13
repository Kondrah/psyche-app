import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { getDb } from "../src/db/client";
import { nextOccurrence } from "../src/lib/recurrence";
import * as tasks from "../src/db/repositories/tasks";
import * as projects from "../src/db/repositories/projects";
import * as items from "../src/db/repositories/items";
import { createRecord, setMeta } from "../src/db/repositories/knowledge";
import { addTag } from "../src/db/repositories/tags";
import { searchAll } from "../src/db/repositories/search";
import { weekReview, weekLines } from "../src/db/repositories/weekly";
import { buildJsonExport } from "../src/services/exporter";

const REF = "2026-11-04"; // quarta-feira

describe("próxima ocorrência", () => {
  it("cada regra avança a partir da data da tarefa", () => {
    expect(nextOccurrence(REF, "daily", REF)).toBe("2026-11-05");
    expect(nextOccurrence(REF, "weekly", REF)).toBe("2026-11-11");
    expect(nextOccurrence(REF, "monthly", REF)).toBe("2026-12-04");
  });
  it("dias úteis pulam o fim de semana", () => {
    expect(nextOccurrence("2026-11-06", "weekdays", "2026-11-06")).toBe("2026-11-09");
  });
  it("atraso não acumula: a próxima cai depois de hoje", () => {
    expect(nextOccurrence("2026-10-20", "daily", REF)).toBe("2026-11-05");
    expect(nextOccurrence("2026-10-07", "weekly", REF)).toBe("2026-11-11");
  });
  it("concluir adiantado respeita a data prevista", () => {
    expect(nextOccurrence("2026-11-20", "weekly", REF)).toBe("2026-11-27");
  });
  it("mês mais curto usa o último dia e o dia original volta depois", () => {
    expect(nextOccurrence("2026-01-31", "monthly", "2026-01-31")).toBe("2026-02-28");
    expect(nextOccurrence("2026-01-31", "monthly", "2026-02-28")).toBe("2026-03-31");
  });
});

describe("tarefa recorrente", () => {
  beforeEach(async () => {
    await freshDb();
  });
  const titled = (t: string) => getDb().select<{ id: string; due_date: string; done_at: string | null; recurrence: string | null }>("SELECT * FROM tasks WHERE title = ? ORDER BY due_date", [t]);

  it("concluir cria a próxima com os mesmos dados e tags", async () => {
    const pid = await projects.createProject({ title: "P" });
    const t = await tasks.createTask({ title: "Regar", dueDate: REF, dueTime: "07:00", priority: 2, notes: "n", projectId: pid });
    await tasks.updateTask(t.id, { recurrence: "daily" });
    await addTag({ type: "task", id: t.id }, "casa");
    await tasks.setTaskDone(t.id, true, REF);
    const rows = await titled("Regar");
    expect(rows.map((r) => [r.due_date, !!r.done_at])).toEqual([[REF, true], ["2026-11-05", false]]);
    const next = (await tasks.getTask(rows[1].id))!;
    expect([next.dueTime, next.priority, next.notes, next.recurrence, next.projectId]).toEqual(["07:00", 2, "n", "daily", pid]);
    const [{ n }] = await getDb().select<{ n: number }>("SELECT COUNT(*) AS n FROM entity_tags WHERE entity_id = ?", [next.id]);
    expect(Number(n)).toBe(1);
  });

  it("reabrir desfaz a próxima; concluir de novo não duplica", async () => {
    const t = await tasks.createTask({ title: "Regar", dueDate: REF });
    await tasks.updateTask(t.id, { recurrence: "weekly" });
    await tasks.setTaskDone(t.id, true, REF);
    await tasks.setTaskDone(t.id, false, REF);
    expect((await titled("Regar")).map((r) => [r.due_date, !!r.done_at])).toEqual([[REF, false]]);
    await tasks.setTaskDone(t.id, true, REF);
    expect(await titled("Regar")).toHaveLength(2);
  });

  it("reabrir depois de a próxima ser concluída não cria duas séries", async () => {
    const t = await tasks.createTask({ title: "Regar", dueDate: REF });
    await tasks.updateTask(t.id, { recurrence: "daily" });
    await tasks.setTaskDone(t.id, true, REF);
    const next = (await titled("Regar"))[1];
    await tasks.setTaskDone(next.id, true, "2026-11-05");
    await tasks.setTaskDone(t.id, false, "2026-11-05");
    const reopened = (await tasks.getTask(t.id))!;
    expect(reopened.recurrence).toBeNull();
    expect((await titled("Regar")).filter((r) => r.recurrence && !r.done_at)).toHaveLength(1);
  });

  it("tirar a data tira a repetição; tarefa comum continua como antes", async () => {
    const t = await tasks.createTask({ title: "Regar", dueDate: REF });
    await tasks.updateTask(t.id, { recurrence: "daily" });
    await tasks.updateTask(t.id, { dueDate: null });
    expect((await tasks.getTask(t.id))!.recurrence).toBeNull();
    await tasks.setTaskDone(t.id, true, REF);
    expect(await titled("Regar")).toHaveLength(1);
  });
});

describe("projetos", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("progresso, próxima ação e atrasadas vêm das tarefas", async () => {
    const id = await projects.createProject({ title: "Monografia", outcome: "Entregue e aprovada" });
    await tasks.createTask({ title: "Sem data", projectId: id, priority: 3 });
    await tasks.createTask({ title: "Atrasada", projectId: id, dueDate: "2026-11-01" });
    const d = await tasks.createTask({ title: "Feita", projectId: id, dueDate: "2026-10-01" });
    await tasks.setTaskDone(d.id, true, REF);
    const p = (await projects.getProject(id, REF))!;
    expect([p.total, p.done, p.overdue, p.nextAction?.title]).toEqual([3, 1, 1, "Atrasada"]);
  });

  it("sem tarefa pendente, o projeto em andamento aparece como parado; pausado não", async () => {
    const a = await projects.createProject({ title: "A" });
    const b = await projects.createProject({ title: "B" });
    await projects.setProjectStatus(b, "paused");
    expect((await projects.projectsWithoutNextAction(REF)).map((p) => p.id)).toEqual([a]);
  });

  it("excluir o projeto preserva as tarefas", async () => {
    const id = await projects.createProject({ title: "A" });
    const t = await tasks.createTask({ title: "Fica", projectId: id });
    await projects.deleteProject(id);
    const kept = (await tasks.getTask(t.id))!;
    expect([kept.title, kept.projectId]).toEqual(["Fica", null]);
  });

  it("entra na busca, na revisão da semana e na exportação", async () => {
    const id = await projects.createProject({ title: "Reforma da casa", outcome: "Telhado novo" });
    expect((await searchAll("telhado")).map((r) => r.ref)).toEqual([{ type: "project", id }]);
    const w = await weekReview(REF);
    expect(w.projects.stalled.map((p) => p.title)).toEqual(["Reforma da casa"]);
    expect(weekLines(w).join(" | ")).toContain("1 projeto em andamento, 1 sem próxima ação");
    expect(JSON.parse(await buildJsonExport()).data.projects[0].title).toBe("Reforma da casa");
  });

  it("nome vazio é recusado", async () => {
    await expect(projects.createProject({ title: "  " })).rejects.toThrow();
  });
});

describe("página nova deixada em branco", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("é descartada ao sair", async () => {
    const i = await items.createItem({ kind: "note" });
    expect(await items.discardIfUntouched(i.id)).toBe(true);
    expect(await items.getItem(i.id)).toBeNull();
  });

  it("registro de Conhecimento só com os valores iniciais também", async () => {
    const q = await createRecord("question");
    expect(await items.discardIfUntouched(q.id)).toBe(true);
    const b = await createRecord("book");
    expect(await items.discardIfUntouched(b.id)).toBe(true);
  });

  it("qualquer conteúdo a preserva", async () => {
    const title = await items.createItem({ kind: "note" });
    await items.updateItem(title.id, { title: "Agora tem título" });
    const body = await items.createItem({ kind: "note" });
    await items.updateItem(body.id, { content: "texto" });
    const tag = await items.createItem({ kind: "note" });
    await addTag({ type: "item", id: tag.id }, "x");
    const fields = await createRecord("book");
    await setMeta(fields.id, { fields: { author: "Alguém" } });
    for (const i of [title, body, tag, fields]) {
      expect(await items.discardIfUntouched(i.id)).toBe(false);
      expect(await items.getItem(i.id)).not.toBeNull();
    }
  });

  it("item vazio de antes desta sessão nunca é apagado", async () => {
    const i = await items.createItem({ kind: "note", title: "x" });
    await items.updateItem(i.id, { title: "" });
    expect(await items.discardIfUntouched(i.id)).toBe(false);
    expect(await items.getItem(i.id)).not.toBeNull();
  });
});
