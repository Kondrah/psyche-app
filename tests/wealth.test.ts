import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as w from "../src/db/repositories/wealth";
import * as fin from "../src/db/repositories/finance";
import { today } from "../src/lib/dates";

beforeEach(async () => {
  await freshDb();
});

describe("caixinhas", () => {
  it("aportes à mão ou saldo de uma conta ligada", async () => {
    await expect(w.saveGoal({ name: "Viagem", target: 0 })).rejects.toThrow();
    const trip = await w.saveGoal({ name: "Viagem", target: 500000, dueDate: "2027-07-01" });
    await w.moveGoal(trip, 120000, "13º");
    await w.moveGoal(trip, -20000);
    await expect(w.moveGoal(trip, 0)).rejects.toThrow();

    const acc = await fin.createAccount({ name: "Poupança", type: "savings", openingBalance: 30000 });
    const other = await fin.createAccount({ name: "Corrente" });
    await fin.createTransaction({ kind: "transfer", amount: 10000, date: today(), description: "guardar", accountId: other, toAccountId: acc });
    const reserve = await w.saveGoal({ name: "Reserva", target: 1000000, accountId: acc });
    await expect(w.moveGoal(reserve, 100)).rejects.toThrow(/saldo de uma conta/);

    const goals = await w.listGoals();
    expect(goals.map((g) => [g.name, g.saved])).toEqual([
      ["Viagem", 100000],
      ["Reserva", 40000],
    ]);
    await w.archiveGoal(trip);
    expect((await w.listGoals()).map((g) => g.name)).toEqual(["Reserva"]);
  });
});

describe("patrimônio líquido", () => {
  it("contas − cartão em aberto + bens − dívidas, pelo último valor informado em cada mês", async () => {
    const acc = await fin.createAccount({ name: "Corrente", openingBalance: 100000, openingDate: "2026-01-01" });
    const card = await fin.createCard({ name: "Cartão", closingDay: 25, dueDay: 5, paymentAccountId: acc });
    await fin.createTransaction({ kind: "expense", amount: 30000, date: "2026-02-10", description: "compra", cardId: card });
    await fin.createTransaction({ kind: "card_payment", amount: 30000, date: "2026-03-05", description: "fatura", accountId: acc, cardId: card, statement: "2026-03" });
    const car = await w.createAsset("Carro", "asset", 4000000, "2026-01-15");
    await w.setAssetValue(car, 3800000, "2026-03-01");
    await w.createAsset("Financiamento", "debt", 1000000, "2026-02-01");
    await expect(w.setAssetValue(car, -1)).rejects.toThrow();

    const s = await w.netWorthSeries("2026-01", "2026-03");
    expect(s.map((p) => [p.month, p.accounts, p.cardDebt, p.assets, p.debts, p.net])).toEqual([
      ["2026-01", 100000, 0, 4000000, 0, 4100000],
      ["2026-02", 100000, 30000, 4000000, 1000000, 3070000],
      ["2026-03", 70000, 0, 3800000, 1000000, 2870000],
    ]);
    expect((await w.listAssets()).map((a) => [a.name, a.value])).toEqual([
      ["Carro", 3800000],
      ["Financiamento", 1000000],
    ]);
  });
});

describe("dízimo e esmola", () => {
  it("% da receita do mês, com estornos descontados; sem receita, sem %", async () => {
    const acc = await fin.createAccount({ name: "Corrente" });
    const cats = await fin.listFinCategories("expense");
    const find = async (n: string) => cats.find((c) => c.name === n)?.id ?? (await fin.createFinCategory("expense", n));
    const tithe = await find("Dízimo");
    const alms = await find("Esmola");
    const salary = (await fin.listFinCategories("income"))[0].id;
    await fin.createTransaction({ kind: "income", amount: 500000, date: "2026-10-05", description: "salário", accountId: acc, categoryId: salary });
    await fin.createTransaction({ kind: "expense", amount: 50000, date: "2026-10-06", description: "dízimo", accountId: acc, categoryId: tithe });
    await fin.createTransaction({ kind: "expense", amount: 5000, date: "2026-10-07", description: "esmola", accountId: acc, categoryId: alms });
    await fin.createTransaction({ kind: "refund", amount: 1000, date: "2026-10-08", description: "devolvida", accountId: acc, categoryId: alms });
    await fin.createTransaction({ kind: "expense", amount: 2000, date: "2026-11-02", description: "esmola", accountId: acc, categoryId: alms });

    await expect(w.setGivingConfig({ titheCategoryId: tithe, almsCategoryId: alms, goalPct: 120 })).rejects.toThrow();
    await w.setGivingConfig({ titheCategoryId: tithe, almsCategoryId: alms, goalPct: 10 });
    const s = await w.givingSeries("2026-10", "2026-11", await w.getGivingConfig());
    expect(s[0]).toMatchObject({ income: 500000, tithe: 50000, alms: 4000 });
    expect(s[0].pct).toBeCloseTo(10.8, 5);
    expect(s[1]).toMatchObject({ income: 0, alms: 2000, pct: null });
  });
});
