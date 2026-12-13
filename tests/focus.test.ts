import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { createTask, deleteTask } from "../src/db/repositories/tasks";
import { createProject, ensureProjectNotes, getProject } from "../src/db/repositories/projects";
import { entriesOfProject, entriesOfTask, formatDuration, recordTimeEntry, secondsByProject } from "../src/db/repositories/timeEntries";
import { getItem } from "../src/db/repositories/items";
import { relatedTo } from "../src/db/repositories/relations";
import { nowAndNext, RuleBlock } from "../src/lib/rule";

beforeEach(async () => {
  await freshDb();
});

describe("foco em qualquer tarefa (P2-14, v30)", () => {
  it("registra o tempo na tarefa e no projeto dela", async () => {
    const pid = await createProject({ title: "Monografia" });
    const t = await createTask({ title: "Escrever introdução", projectId: pid });
    await recordTimeEntry({ taskId: t.id, startedAt: "2026-11-15T13:00:00Z", endedAt: "2026-11-15T13:25:00Z", seconds: 1500 });
    await recordTimeEntry({ taskId: t.id, startedAt: "2026-11-15T14:00:00Z", endedAt: "2026-11-15T14:50:00Z", seconds: 3000 });
    expect((await entriesOfTask(t.id)).map((e) => e.seconds)).toEqual([3000, 1500]);
    expect((await secondsByProject()).get(pid)).toBe(4500);
    expect(formatDuration(4500)).toBe("1 h 15 min");
    // Excluir a tarefa não apaga o tempo do projeto.
    await deleteTask(t.id);
    expect((await entriesOfProject(pid)).map((e) => e.title)).toEqual(["Escrever introdução", "Escrever introdução"]);
  });
  it("recusa duração inválida ou tarefa inexistente", async () => {
    const t = await createTask({ title: "X" });
    await expect(recordTimeEntry({ taskId: t.id, startedAt: "a", endedAt: "b", seconds: -1 })).rejects.toThrow();
    await expect(recordTimeEntry({ taskId: "nao-existe", startedAt: "a", endedAt: "b", seconds: 60 })).rejects.toThrow(/não existe/);
  });
});

describe("notas do projeto (P2-11)", () => {
  it("cria uma vez, liga ao projeto e reaproveita", async () => {
    const pid = await createProject({ title: "Reforma do quarto", outcome: "Quarto pintado" });
    const a = await ensureProjectNotes(pid);
    const b = await ensureProjectNotes(pid);
    expect(b).toBe(a);
    const item = (await getItem(a))!;
    expect(item.kind).toBe("note");
    expect(item.title).toBe("Notas: Reforma do quarto");
    expect(item.content).toContain("> Quarto pintado");
    expect((await getProject(pid, "2026-11-15"))!.notesItemId).toBe(a);
    expect((await relatedTo({ type: "project", id: pid })).map((r) => r.ref.id)).toContain(a);
  });
});

describe("Agora / Próximo (P2-13)", () => {
  const blocks: RuleBlock[] = [
    { id: "1", kind: "prayer", label: "Laudes", start: "06:30", end: "07:00", days: "1111111" },
    { id: "2", kind: "study", label: "Estudo", start: "08:00", end: "10:00", days: "0111110" },
    { id: "3", kind: "rest", label: "Descanso", start: "22:00", end: "06:00", days: "1111111" },
  ];
  it("acha o bloco em curso e o seguinte", () => {
    // 16/11/2026 é segunda-feira.
    expect(nowAndNext(blocks, "2026-11-16", "08:30")).toMatchObject({ now: { id: "2" }, next: { id: "3" } });
    expect(nowAndNext(blocks, "2026-11-16", "07:30")).toMatchObject({ now: null, next: { id: "2" } });
    expect(nowAndNext(blocks, "2026-11-16", "23:00")).toMatchObject({ now: { id: "3" }, next: null });
    // Domingo não tem estudo.
    expect(nowAndNext(blocks, "2026-11-15", "07:30").next?.id).toBe("3");
  });
});
