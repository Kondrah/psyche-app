import { describe, expect, it } from "vitest";
import { parseCapture } from "../src/lib/capture";

// 2026-11-03 é terça-feira.
const REF = "2026-11-03";
const p = (s: string) => parseCapture(s, REF);

describe("captura em uma linha", () => {
  it("data vira tarefa", () => {
    expect(p("pagar luz sex")).toMatchObject({ kind: "task", title: "pagar luz", date: "2026-11-06" });
    expect(p("ligar pro João amanhã !")).toMatchObject({ kind: "task", title: "ligar pro João", date: "2026-11-04", priority: 1 });
    expect(p("entregar trabalho depois de amanhã")).toMatchObject({ kind: "task", date: "2026-11-05" });
    expect(p("revisar ter")).toMatchObject({ date: "2026-11-10" }); // a próxima terça, não hoje
    expect(p("prova 05/01")).toMatchObject({ kind: "task", date: "2027-01-05" }); // já passou neste ano
    expect(p("prova 20/11")).toMatchObject({ date: "2026-11-20" });
    expect(p("prova 31/02").kind).toBe("inbox"); // data inválida não vira data
  });

  it("dinheiro só com R$ ou centavos com vírgula", () => {
    expect(p("café 12,50 #alimentação")).toMatchObject({ kind: "expense", title: "café", amount: 1250, tags: ["alimentação"] });
    expect(p("livro R$ 40")).toMatchObject({ kind: "expense", amount: 4000, title: "livro" });
    expect(p("livro R$40,90")).toMatchObject({ amount: 4090 });
    expect(p("notebook 1.234,56")).toMatchObject({ amount: 123456 });
    expect(p("+ bolsa 300,00")).toMatchObject({ kind: "income", title: "bolsa", amount: 30000 });
    expect(p("ler capítulo 3").kind).toBe("inbox");
    expect(p("ler 12.5 páginas").kind).toBe("inbox");
  });

  it("prefixos explícitos e pergunta", () => {
    expect(p("? o que é tautologia")).toMatchObject({ kind: "question", title: "o que é tautologia" });
    expect(p("intenção: pela saúde da avó")).toMatchObject({ kind: "intention", title: "pela saúde da avó" });
    expect(p("nota: ideia para o TCC amanhã")).toMatchObject({ kind: "note", title: "ideia para o TCC amanhã", date: null });
    expect(p("t: revisar slides")).toMatchObject({ kind: "task", title: "revisar slides", date: null });
    expect(p("g: almoço").kind).toBe("inbox"); // gasto sem valor não pode ser gravado
    expect(p("g: almoço 18,00")).toMatchObject({ kind: "expense", amount: 1800 });
  });

  it("o resto vai para a caixa de entrada, com o texto original", () => {
    expect(p("pensar sobre Kant e a coisa em si")).toMatchObject({ kind: "inbox", raw: "pensar sobre Kant e a coisa em si" });
    expect(p("  ")).toMatchObject({ kind: "inbox", title: "" });
  });
});

import { beforeEach } from "vitest";
import { freshDb } from "./helpers";
import { getDb } from "../src/db/client";
import * as cap from "../src/db/repositories/capture";
import * as fin from "../src/db/repositories/finance";
import { tasksOn } from "../src/db/repositories/tasks";
import { listIntentions } from "../src/db/repositories/prayer";
import { listRecords } from "../src/db/repositories/knowledge";

describe("gravar capturas e triar", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("cada tipo vai para a sua área", async () => {
    await cap.capture("pagar luz sex", REF);
    expect((await tasksOn("2026-11-06")).map((t) => t.title)).toEqual(["pagar luz"]);
    await cap.capture("intenção: pela avó", REF);
    expect((await listIntentions()).map((i) => i.title)).toEqual(["pela avó"]);
    await cap.capture("? o que é tautologia", REF);
    expect((await listRecords()).map((r) => [r.type, r.title])).toEqual([["question", "o que é tautologia"]]);
    expect((await cap.capture("pensar sobre Kant", REF)).kind).toBe("inbox");
    expect(await cap.inboxCount()).toBe(1);
  });

  it("gasto exige uma conta; usa a categoria da #tag quando existir", async () => {
    await expect(cap.capture("café 12,50", REF)).rejects.toThrow(/crie antes uma conta/);
    const acc = await fin.createAccount({ name: "Corrente" });
    const cats = await fin.listFinCategories("expense");
    const anyCat = cats[0];
    const r = await cap.capture(`café 12,50 #${anyCat.name.toUpperCase()}`, REF);
    expect(r.kind).toBe("expense");
    const [tx] = await fin.listTransactions({});
    expect([tx.amount, tx.description, tx.accountId, tx.categoryId, tx.date]).toEqual([1250, "café", acc, anyCat.id, REF]);
  });

  it("triagem: o destino é escolhido, data e valor do texto são aproveitados; descartar só marca", async () => {
    const a = await cap.addToInbox("revisar slides sex");
    const b = await cap.addToInbox("ideia solta");
    const c = await cap.addToInbox("almoço");
    await cap.triage(a, "task", undefined, REF);
    expect((await tasksOn("2026-11-06")).map((t) => t.title)).toEqual(["revisar slides"]);
    await cap.triage(b, "discard");
    await expect(cap.triage(c, "expense", undefined, REF)).rejects.toThrow(/valor/);
    expect((await cap.listInbox()).map((i) => i.text)).toEqual(["almoço"]); // continua na caixa
    await expect(cap.triage(a, "note")).rejects.toThrow(/já foi triado/);
    await cap.undoTriage(b);
    expect((await cap.listInbox()).length).toBe(2);
  });

  it("desfazer a triagem apaga o que ela criou e devolve o item à caixa", async () => {
    await fin.createAccount({ name: "Corrente" });
    const n = async (table: string) => Number((await getDb().select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n);
    const cases = [
      ["task", "ligar para o dentista", "tasks"],
      ["note", "ideia solta", "items"],
      ["question", "o que é tautologia", "items"],
      ["expense", "café 12,50", "fin_transactions"],
      ["income", "bolsa 300,00", "fin_transactions"],
      ["intention", "pela paz", "prayer_intentions"],
    ] as const;
    for (const [kind, text, table] of cases) {
      const before = await n(table);
      const id = await cap.addToInbox(text);
      await cap.triage(id, kind, undefined, REF);
      expect(await n(table), kind).toBe(before + 1);
      await cap.undoTriage(id);
      expect(await n(table), kind).toBe(before);
      expect((await cap.listInbox()).map((i) => i.id), kind).toContain(id);
      // Triar de novo não duplica: era assim que um gasto acabava contado duas vezes.
      await cap.triage(id, kind, undefined, REF);
      expect(await n(table), kind).toBe(before + 1);
    }
  });

  it("desfazer um descarte só devolve o item; repetir o desfazer não apaga mais nada", async () => {
    const t = await cap.addToInbox("tarefa que fica");
    const saved = await cap.triage(t, "task", undefined, REF);
    const d = await cap.addToInbox("descartado");
    await cap.triage(d, "discard");
    await cap.undoTriage(d);
    await cap.undoTriage(d);
    expect((await cap.listInbox()).map((i) => i.text)).toEqual(["descartado"]);
    expect(saved?.id).toBeTruthy();
    expect(Number((await getDb().select<{ n: number }>("SELECT COUNT(*) AS n FROM tasks WHERE id = ?", [saved!.id]))[0].n)).toBe(1);
  });
});
