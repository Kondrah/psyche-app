import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as fin from "../src/db/repositories/finance";

beforeEach(async () => {
  await freshDb();
});

describe("competência × caixa (cenário do relatório)", () => {
  it("pagar a fatura antiga mexe no caixa; a compra no cartão, só na competência da fatura", async () => {
    const acc = await fin.createAccount({ name: "Corrente", openingBalance: 500000, openingDate: "2026-10-01" });
    const sav = await fin.createAccount({ name: "Poupança" });
    const card = await fin.createCard({ name: "Visa", closingDay: 1, dueDay: 8, paymentAccountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 40000, date: "2026-10-10", description: "livros", cardId: card });
    await fin.createTransaction({ kind: "card_payment", amount: 40000, date: "2026-11-02", description: "fatura", accountId: acc, cardId: card, statement: "2026-11" });
    await fin.createTransaction({ kind: "income", amount: 300000, date: "2026-11-05", description: "bolsa", accountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 15000, date: "2026-11-06", description: "livro usado", cardId: card });
    await fin.createTransaction({ kind: "transfer", amount: 100000, date: "2026-11-07", description: "reserva", accountId: acc, toAccountId: sav });

    const nov = (await fin.monthlyTotals("2026-11", "2026-11")).get("2026-11")!;
    const cash = await fin.cashFlow("2026-11-01", "2026-11-30");
    // Competência: a compra de outubro está na fatura de novembro (fecha dia 1); a de 06/11, na de dezembro.
    expect(nov.netExpense).toBe(40000);
    expect(nov.income).toBe(300000);
    // Caixa: entrou a bolsa, saiu o pagamento da fatura; a transferência entre contas próprias se anula.
    expect(cash).toEqual({ inflow: 300000, outflow: 40000, net: 260000 });
  });

  it("disponível até o fim do mês desconta contas e faturas que ainda vão vencer", async () => {
    const acc = await fin.createAccount({ name: "Corrente", openingBalance: 100000, openingDate: "2026-10-01" });
    const card = await fin.createCard({ name: "Visa", closingDay: 1, dueDay: 20, paymentAccountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 30000, date: "2026-10-15", description: "compra", cardId: card }); // fatura de nov, vence 20/11
    await fin.createTransaction({ kind: "expense", status: "planned", amount: 12000, date: "2026-11-25", description: "luz", accountId: acc });
    await fin.createTransaction({ kind: "expense", status: "planned", amount: 9999, date: "2026-12-02", description: "dezembro", accountId: acc });
    await fin.createTransaction({ kind: "income", status: "planned", amount: 50000, date: "2026-11-28", description: "bolsa", accountId: acc });
    const a = await fin.availableUntilMonthEnd("2026-11-03");
    expect(a).toEqual({ balance: 100000, incoming: 50000, outgoing: 42000, available: 108000 });
  });
});

import { buildReview, suggestCategory } from "../src/services/finance-import/review";

describe("regras de categorização", () => {
  it("valem antes do histórico, respeitam o lado e ignoram acentos e maiúsculas", async () => {
    const cats = await fin.listFinCategories();
    const exp = cats.filter((c) => c.kind === "expense");
    const inc = cats.find((c) => c.kind === "income")!;
    const [a, b] = exp;
    await fin.createRule("Livraria Cultura", a.id);
    const rules = (await fin.listRules()).map((r) => ({ pattern: r.pattern, categoryId: r.categoryId }));
    const history = new Map([["livraria cultura", b.id]]);
    expect(suggestCategory("COMPRA LIVRARIA CULTURA 12/03", "expense", history, cats, rules)).toBe(a.id);
    expect(suggestCategory("LIVRARIA CULTURA", "income", new Map(), cats, rules)).not.toBe(a.id); // regra de despesa não vale para receita
    await expect(fin.createRule("12", inc.id)).rejects.toThrow(/2 letras/);
  });

  it("aplicar às sem categoria nunca troca uma categoria escolhida", async () => {
    const acc = await fin.createAccount({ name: "Corrente" });
    const [a, b] = (await fin.listFinCategories("expense"));
    await fin.createTransaction({ kind: "expense", amount: 1000, date: "2026-11-01", description: "Padaria São José", accountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 2000, date: "2026-11-02", description: "Padaria Pão Quente", accountId: acc, categoryId: b.id });
    await fin.createRule("padaria", a.id);
    expect(await fin.applyRulesToUncategorized()).toBe(1);
    const txs = await fin.listTransactions({});
    expect(txs.map((t) => [t.description, t.categoryId]).sort()).toEqual([["Padaria Pão Quente", b.id], ["Padaria São José", a.id]]);
  });
});

describe("duplicatas na importação", () => {
  it("dois cafés iguais no mesmo dia: os dois entram marcados (nada some em silêncio)", () => {
    const rows = buildReview(
      [
        { date: "2026-11-03", description: "CAFE DA ESQUINA", amount: -450, raw: "a" },
        { date: "2026-11-03", description: "CAFE DA ESQUINA", amount: -450, raw: "b" },
      ] as never,
      { accountId: "acc", card: null },
      [],
      new Map(),
      [],
    );
    expect(rows.map((r) => [r.include, r.duplicate])).toEqual([
      [true, null],
      [true, "in-file"],
    ]);
  });
});
