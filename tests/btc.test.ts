import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { btcToCents, formatBtc, formatBtcAmount, parseBtc } from "../src/lib/btc";
import * as fin from "../src/db/repositories/finance";
import { getBtc, setBtcRate, setBtcShow } from "../src/db/repositories/btc";

beforeEach(async () => {
  await freshDb();
});

describe("total em Bitcoin", () => {
  it("divide os centavos pela cotação, com 8 casas", () => {
    expect(formatBtc(35_000_000, 35_000_000)).toBe("₿ 1,00000000");
    expect(formatBtc(123_456, 35_109_000)).toBe("₿ 0,00351636");
    expect(formatBtc(-17_500_000, 35_000_000)).toBe("−₿ 0,50000000");
    expect(formatBtc(0, 35_000_000)).toBe("₿ 0,00000000");
  });

  it("sem cotação válida não inventa valor", () => {
    for (const r of [null, undefined, 0, -1, NaN]) expect(formatBtc(1000, r)).toBeNull();
  });

  it("guarda a cotação e a escolha; voltar a reais não perde a cotação", async () => {
    expect((await getBtc()).show).toBe(false);
    await expect(setBtcRate(0, "digitada")).rejects.toThrow(/maior que zero/);
    await setBtcRate(35_109_000, "CoinGecko");
    expect(await getBtc()).toMatchObject({ show: true, rate: 35_109_000, source: "CoinGecko" });
    await setBtcShow(false);
    expect(await getBtc()).toMatchObject({ show: false, rate: 35_109_000 });
  });
});

describe("edição do saldo", () => {
  it("lê valores em BTC nos dois formatos", () => {
    expect(parseBtc("0,5")).toBe(50_000_000);
    expect(parseBtc("0.5")).toBe(50_000_000);
    expect(parseBtc("₿ 1.234,00000001")).toBe(123_400_000_001);
    expect(parseBtc("-0,1")).toBe(-10_000_000);
    expect(parseBtc("−0,1")).toBe(-10_000_000);
    expect(parseBtc("0,")).toBe(0);
    for (const bad of ["", "abc", "1,2,3", "1.2.3", "-", ",", "22000000"]) expect(parseBtc(bad), bad).toBeNull();
    expect(btcToCents(50_000_000, 35_102_400)).toBe(17_551_200);
    expect(formatBtcAmount(-17_551_200, 35_102_400)).toBe("-0,50000000");
  });

  it("ajusta o saldo atual sem criar movimentação nem mexer em receitas e despesas", async () => {
    const a = await fin.createAccount({ name: "Corrente", openingBalance: 100_000, openingDate: "2026-01-01" });
    const b = await fin.createAccount({ name: "Poupança", openingBalance: 5_000 });
    await fin.createTransaction({ kind: "expense", amount: 30_000, date: "2026-02-10", description: "compra", accountId: a });
    await fin.createTransaction({ kind: "transfer", amount: 10_000, date: "2026-02-11", description: "guardar", accountId: a, toAccountId: b });
    const before = await fin.monthlyTotals("2026-02", "2026-02");
    await fin.setAccountBalances({ [a]: 250_000, [b]: -1_500 });
    const bal = await fin.accountBalances();
    expect([bal.get(a)!.current, bal.get(b)!.current]).toEqual([250_000, -1_500]);
    expect(await fin.monthlyTotals("2026-02", "2026-02")).toEqual(before);
    expect(await fin.listTransactions({})).toHaveLength(2);
    // As movimentações seguintes continuam somando a partir do novo saldo.
    await fin.createTransaction({ kind: "income", amount: 1_000, date: "2026-03-01", description: "extra", accountId: a });
    expect((await fin.accountBalances()).get(a)!.current).toBe(251_000);
  });

  it("recusa valores inválidos sem alterar nenhuma conta", async () => {
    const a = await fin.createAccount({ name: "Corrente", openingBalance: 100 });
    await expect(fin.setAccountBalances({ [a]: 500, inexistente: 1 })).rejects.toThrow(/não encontrada/);
    await expect(fin.setAccountBalances({ [a]: 1.5 })).rejects.toThrow(/inválido/);
    expect((await fin.accountBalances()).get(a)!.current).toBe(100);
  });

  it("mudar o valor do Bitcoin pode manter a exibição em reais", async () => {
    await setBtcRate(30_000_000, "digitada", false);
    expect(await getBtc()).toMatchObject({ show: false, rate: 30_000_000, source: "digitada" });
  });
});
