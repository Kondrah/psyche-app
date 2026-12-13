import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { getDb } from "../src/db/client";
import { createDeadline, overdueDeadlines, setDeadlineDone } from "../src/db/repositories/deadlines";
import { createTask, getTask, moveTasks } from "../src/db/repositories/tasks";
import { capture, listInbox, undoCapture } from "../src/db/repositories/capture";
import { createAccount } from "../src/db/repositories/finance";

beforeEach(async () => {
  await freshDb();
});

const count = async (table: string) => Number((await getDb().select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n);

describe("prazos vencidos na folha do dia (P1-01)", () => {
  it("lista só os vencidos e não concluídos, do mais antigo ao mais recente", async () => {
    const now = new Date(2026, 10, 15, 12, 0);
    const a = await createDeadline({ title: "Prova", dueAt: "2026-11-13T08:00" });
    await createDeadline({ title: "Entrega", dueAt: "2026-11-17T23:59" });
    const c = await createDeadline({ title: "Antigo", dueAt: "2026-10-01T10:00" });
    const d = await createDeadline({ title: "Feito", dueAt: "2026-11-01T10:00" });
    await setDeadlineDone(d.id, true);
    expect((await overdueDeadlines(now)).map((x) => x.id)).toEqual([c.id, a.id]);
  });
});

describe("mover várias tarefas de uma vez (P1-06)", () => {
  it("move numa transação e devolve as datas anteriores para desfazer", async () => {
    const t1 = await createTask({ title: "A", dueDate: "2026-11-10" });
    const t2 = await createTask({ title: "B", dueDate: "2026-11-12", dueTime: "09:00" });
    const before = await moveTasks([t1, t2].map((t) => ({ id: t.id, date: "2026-11-15" })));
    expect((await getTask(t1.id))!.dueDate).toBe("2026-11-15");
    expect((await getTask(t2.id))!.dueTime).toBe("09:00");
    await moveTasks(before);
    expect((await getTask(t1.id))!.dueDate).toBe("2026-11-10");
    expect((await getTask(t2.id))!.dueDate).toBe("2026-11-12");
  });
  it("uma data inválida não move nenhuma", async () => {
    const t1 = await createTask({ title: "A", dueDate: "2026-11-10" });
    await expect(moveTasks([{ id: t1.id, date: "2026-13-40" }])).rejects.toThrow();
    expect((await getTask(t1.id))!.dueDate).toBe("2026-11-10");
  });
});

describe("desfazer a captura (P1-06)", () => {
  it("apaga a tarefa, o gasto, a pergunta, a intenção, a nota ou a linha da caixa", async () => {
    await createAccount({ name: "Conta", type: "checking", openingBalance: 0 });
    const cases: [string, string][] = [
      ["pagar luz amanhã", "tasks"],
      ["café 12,50", "fin_transactions"],
      ["? o que é tautologia", "items"],
      ["intenção: pela família", "prayer_intentions"],
      ["nota: lembrar disto", "items"],
    ];
    for (const [text, table] of cases) {
      const base = await count(table);
      const saved = await capture(text, "2026-11-15");
      expect(await count(table), text).toBe(base + 1);
      await undoCapture(saved);
      expect(await count(table), text).toBe(base);
    }
    const saved = await capture("uma coisa qualquer", "2026-11-15");
    expect(saved.kind).toBe("inbox");
    await undoCapture(saved);
    expect(await listInbox()).toHaveLength(0);
  });
});
