import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as fin from "../src/db/repositories/finance";
import { addMonths, statementDates, statementFor, statementPeriod } from "../src/lib/finance";
import { formatMoney, parseMoney, splitInstallments } from "../src/lib/money";
import { searchAll } from "../src/db/repositories/search";
import { detectInstallment, guessColumns, parseCsv, parseDate, parseOfx, parseTextLines, tableToLines, toTable } from "../src/services/finance-import/parse";
import { buildHistory, buildReview, suggestCategory } from "../src/services/finance-import/review";

beforeEach(async () => {
  await freshDb();
});

describe("dinheiro", () => {
  it("interpreta formatos brasileiros e internacionais", () => {
    expect(parseMoney("1.234,56")).toBe(123456);
    expect(parseMoney("R$ -12,30")).toBe(-1230);
    expect(parseMoney("(45,00)")).toBe(-4500);
    expect(parseMoney("1234.5")).toBe(123450);
    expect(parseMoney("1,234.56")).toBe(123456);
    expect(parseMoney("1.234")).toBe(123400);
    expect(parseMoney("12,00 D")).toBe(-1200);
    expect(parseMoney("12,00-")).toBe(-1200);
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
  });

  it("divide parcelas sem perder centavos", () => {
    const p = splitInstallments(10000, 3);
    expect(p).toEqual([3334, 3333, 3333]);
    expect(p.reduce((a, b) => a + b)).toBe(10000);
  });

  it("formata em reais", () => {
    expect(formatMoney(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
});

describe("ciclo do cartão", () => {
  const card = { closingDay: 3, dueDay: 10 };
  it("compra antes do fechamento cai na fatura do mês; no dia do fechamento, na seguinte", () => {
    expect(statementFor("2026-11-02", card)).toBe("2026-11");
    expect(statementFor("2026-11-03", card)).toBe("2026-12");
    expect(statementFor("2026-12-28", card)).toBe("2027-01");
  });
  it("vencimento antes do fechamento empurra para o mês seguinte", () => {
    const c = { closingDay: 25, dueDay: 5 };
    expect(statementFor("2026-11-20", c)).toBe("2026-12");
    expect(statementDates("2026-12", c)).toEqual({ closing: "2026-11-25", due: "2026-12-05" });
    expect(statementPeriod("2026-12", c)).toEqual({ from: "2026-10-25", to: "2026-11-24" });
  });
  it("ajusta dias inexistentes no mês", () => {
    expect(statementDates("2027-02", { closingDay: 31, dueDay: 31 }).due).toBe("2027-02-28");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });
});

async function setup() {
  const acc = await fin.createAccount({ name: "Corrente", openingBalance: 100000 });
  const acc2 = await fin.createAccount({ name: "Poupança", type: "savings" });
  const card = await fin.createCard({ name: "Visa", closingDay: 3, dueDay: 10, paymentAccountId: acc, limitAmount: 500000 });
  const cats = await fin.listFinCategories("expense");
  const mercado = cats.find((c) => c.name === "Mercado")!.id;
  return { acc, acc2, card, mercado };
}

describe("modelo contábil sem dupla contagem", () => {
  it("transferência não é receita nem despesa e move o saldo", async () => {
    const { acc, acc2 } = await setup();
    await fin.createTransaction({ kind: "transfer", amount: 30000, date: "2026-10-05", description: "Reserva", accountId: acc, toAccountId: acc2 });
    const b = await fin.accountBalances();
    expect(b.get(acc)!.current).toBe(70000);
    expect(b.get(acc2)!.current).toBe(30000);
    const m = (await fin.monthlyTotals("2026-10", "2026-10")).get("2026-10")!;
    expect(m.income).toBe(0);
    expect(m.netExpense).toBe(0);
  });

  it("compra no cartão conta uma vez; o pagamento da fatura não é despesa", async () => {
    const { acc, card, mercado } = await setup();
    await fin.createTransaction({ kind: "expense", amount: 20000, date: "2026-10-01", description: "Mercado", cardId: card, categoryId: mercado });
    await fin.createTransaction({ kind: "card_payment", amount: 20000, date: "2026-10-10", description: "Fatura", accountId: acc, cardId: card, statement: "2026-10" });
    const m = (await fin.monthlyTotals("2026-10", "2026-10")).get("2026-10")!;
    expect(m.expense).toBe(20000);
    expect(m.netExpense).toBe(20000);
    expect((await fin.accountBalances()).get(acc)!.current).toBe(80000);
    const c = (await fin.listCards())[0];
    const st = (await fin.cardStatements(c, "2026-10-20")).find((s) => s.statement === "2026-10")!;
    expect(st.total).toBe(20000);
    expect(st.state).toBe("paid");
    expect(await fin.cardUsage(card)).toBe(0);
  });

  it("estorno reduz a despesa da categoria, não vira receita", async () => {
    const { card, mercado } = await setup();
    await fin.createTransaction({ kind: "expense", amount: 15000, date: "2026-10-01", description: "Loja", cardId: card, categoryId: mercado });
    await fin.createTransaction({ kind: "refund", amount: 5000, date: "2026-10-02", description: "Estorno loja", cardId: card, categoryId: mercado });
    const m = (await fin.monthlyTotals("2026-10", "2026-10")).get("2026-10")!;
    expect(m.income).toBe(0);
    expect(m.netExpense).toBe(10000);
    const byCat = await fin.categoryTotals("2026-10", "2026-10");
    expect(byCat.find((c) => c.categoryId === mercado)!.total).toBe(10000);
  });

  it("parcelamento no cartão gera uma parcela por fatura e soma o total exato", async () => {
    const { card } = await setup();
    const ids = await fin.createTransaction({ kind: "expense", amount: 100000, date: "2026-11-02", description: "Notebook", cardId: card, installments: 3 });
    expect(ids).toHaveLength(3);
    const txs = await fin.listTransactions({ cardId: card, order: "date_asc" });
    expect(txs.map((t) => t.statement).sort()).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(txs.reduce((s, t) => s + t.amount, 0)).toBe(100000);
    expect(await fin.cardUsage(card)).toBe(100000);
    expect(await fin.deleteTransaction(ids[1], true)).toBe(3);
  });

  it("previstas não entram no saldo atual", async () => {
    const { acc } = await setup();
    await fin.createTransaction({ kind: "expense", status: "planned", amount: 5000, date: "2026-10-20", description: "Luz", accountId: acc });
    const b = (await fin.accountBalances()).get(acc)!;
    expect(b.current).toBe(100000);
    expect(b.projected).toBe(95000);
  });

  it("valida combinações inválidas", async () => {
    const { acc } = await setup();
    await expect(fin.createTransaction({ kind: "transfer", amount: 100, date: "2026-10-01", description: "", accountId: acc, toAccountId: acc })).rejects.toThrow(/diferentes/);
    await expect(fin.createTransaction({ kind: "expense", amount: 0, date: "2026-10-01", description: "", accountId: acc })).rejects.toThrow(/maior que zero/);
    await expect(fin.createTransaction({ kind: "income", amount: 100, date: "2026-02-30", description: "", accountId: acc })).rejects.toThrow(/Data/);
    await expect(fin.deleteAccount(acc)).resolves.toBeUndefined();
  });

  it("conta com histórico não pode ser excluída", async () => {
    const { acc } = await setup();
    await fin.createTransaction({ kind: "income", amount: 100, date: "2026-10-01", description: "x", accountId: acc });
    await expect(fin.deleteAccount(acc)).rejects.toThrow(/Arquive/);
  });

  it("movimentações entram na busca global", async () => {
    const { acc } = await setup();
    await fin.createTransaction({ kind: "expense", amount: 4590, date: "2026-10-01", description: "Livraria Cultura", accountId: acc });
    const r = await searchAll("livraria");
    expect(r[0]?.ref.type).toBe("transaction");
  });
});

describe("recorrências e orçamento", () => {
  it("gera ocorrências previstas de forma idempotente", async () => {
    const { acc } = await setup();
    await fin.createRecurrence({
      kind: "expense", amount: 9990, description: "Academia", categoryId: null, accountId: acc, toAccountId: null, cardId: null,
      paymentMethod: null, frequency: "monthly", startDate: "2026-01-31", endDate: "2026-04-30",
    });
    expect(await fin.materializeRecurrences(10, "2026-05-01")).toBe(0);
    const txs = await fin.listTransactions({ order: "date_asc" });
    expect(txs.map((t) => t.date)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(txs.every((t) => t.status === "planned")).toBe(true);
  });

  it("copia orçamento do mês anterior sem sobrescrever", async () => {
    const { mercado } = await setup();
    await fin.setBudget("2026-10", mercado, 80000);
    expect(await fin.previousBudgetMonth("2026-11")).toBe("2026-10");
    expect(await fin.copyBudgets("2026-10", "2026-11")).toBe(1);
    await fin.setBudget("2026-11", mercado, 90000);
    expect(await fin.copyBudgets("2026-10", "2026-11")).toBe(0);
    expect((await fin.getBudgets("2026-11")).get(mercado)).toBe(90000);
  });
});

describe("importação", () => {
  it("datas sem ano usam a fatura como âncora", () => {
    expect(parseDate("28/12", "2027-01-10")).toBe("2026-12-28");
    expect(parseDate("05 NOV", "2026-11-10")).toBe("2026-11-05");
    expect(parseDate("31/02/2026", "2026-01-01")).toBeNull();
    expect(parseDate("2026-10-01", "2026-01-01")).toBe("2026-10-01");
  });

  it("CSV com preâmbulo, ponto e vírgula e débito/crédito separados", () => {
    const csv = `Banco X;Agência 1\n\nData;Histórico;Débito;Crédito;Saldo\n01/10/2026;"PIX ENVIADO; JOAO";50,00;;950,00\n02/10/2026;SALARIO;;3.000,00;3.950,00`;
    const t = toTable(parseCsv(csv));
    expect(t.headers[1]).toBe("Histórico");
    const map = guessColumns(t);
    const lines = tableToLines(t, map, "2026-10-31");
    expect(lines.map((l) => [l.date, l.description, l.amount])).toEqual([
      ["2026-10-01", "PIX ENVIADO; JOAO", -5000],
      ["2026-10-02", "SALARIO", 300000],
    ]);
  });

  it("OFX extrai FITID e reconhece cartão", () => {
    const ofx = `OFXHEADER:100\n<OFX><CREDITCARDMSGSRSV1><CCSTMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261005120000[-3:BRT]<TRNAMT>-89.90<FITID>abc1<MEMO>NETFLIX.COM
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261006<TRNAMT>10.00<FITID>abc2<NAME>ESTORNO
</BANKTRANLIST></CCSTMTRS></CREDITCARDMSGSRSV1></OFX>`;
    const r = parseOfx(ofx);
    expect(r.isCreditCard).toBe(true);
    expect(r.lines.map((l) => [l.date, l.amount, l.ref])).toEqual([
      ["2026-10-05", -8990, "abc1"],
      ["2026-10-06", 1000, "abc2"],
    ]);
  });

  it("texto de fatura em PDF: data, descrição, parcela e valor; ignora totais", () => {
    const r = parseTextLines(
      ["Total da fatura R$ 1.234,00", "12/10 MERCADO LIVRE PARC 02/10 R$ 150,00", "15 OUT UBER *TRIP 23,40", "16/10 ESTORNO LOJA -10,00"],
      "2026-11-10",
    );
    expect(r.lines.map((l) => [l.date, l.description, l.amount])).toEqual([
      ["2026-10-12", "MERCADO LIVRE PARC 02/10", 15000],
      ["2026-10-15", "UBER *TRIP", 2340],
      ["2026-10-16", "ESTORNO LOJA", -1000],
    ]);
    expect(r.lines[0].installment).toEqual({ no: 2, total: 10 });
    expect(detectInstallment("Compra 3 de 6")).toBeUndefined();
    expect(detectInstallment("Parcela 3 de 6")).toEqual({ no: 3, total: 6 });
  });

  it("revisão marca duplicatas, sugere categorias e protege contra pagamento em dobro", async () => {
    const { card, mercado } = await setup();
    await fin.createTransaction({ kind: "expense", amount: 2340, date: "2026-10-15", description: "UBER TRIP", cardId: card });
    const cardObj = (await fin.listCards())[0];
    const existing = await fin.existingForDedup({ cardId: card }, "2026-10-01", "2026-10-31");
    const cats = await fin.listFinCategories();
    const rows = buildReview(
      [
        { date: "2026-10-15", description: "UBER *TRIP", amount: 2340, raw: "" },
        { date: "2026-10-16", description: "CARREFOUR", amount: 9000, raw: "" },
        { date: "2026-10-20", description: "PAGAMENTO RECEBIDO", amount: -50000, raw: "" },
        { date: null, description: "???", amount: 100, raw: "" },
      ],
      { accountId: null, card: cardObj },
      existing,
      new Map(),
      cats,
    );
    expect(rows[0].duplicate).toBe("probable");
    expect(rows[0].include).toBe(false);
    expect(rows[1].categoryId).toBe(mercado);
    expect(rows[1].include).toBe(true);
    expect(rows[2].include).toBe(false);
    expect(rows[3].include).toBe(false);
  });

  it("importação grava a origem e pode ser desfeita", async () => {
    const { acc } = await setup();
    const { importId, imported } = await fin.recordImport(
      { fileName: "extrato.csv", storedPath: "1-extrato.csv", format: "csv", accountId: acc, cardId: null, skipped: 1 },
      [
        { kind: "expense", amount: 1000, date: "2026-10-01", description: "A", accountId: acc, importRef: "x1" },
        { kind: "income", amount: 5000, date: "2026-10-02", description: "B", accountId: acc },
      ],
    );
    expect(imported).toBe(2);
    expect((await fin.listTransactions({ importId })).length).toBe(2);
    expect(await fin.undoImport(importId)).toBe(2);
    expect((await fin.listImports())[0].undoneAt).not.toBeNull();
  });

  it("histórico tem prioridade sobre palavras-chave", async () => {
    const cats = await fin.listFinCategories();
    const lazer = cats.find((c) => c.name === "Lazer")!.id;
    const history = buildHistory([{ description: "Padaria Estrela", categoryId: lazer }]);
    expect(suggestCategory("PADARIA ESTRELA 123", "expense", history, cats)).toBe(lazer);
  });
});

describe("série de saldo", () => {
  it("o saldo inicial só entra a partir da data informada", async () => {
    await fin.createAccount({ name: "A", openingBalance: 1000, openingDate: "2026-10-15" });
    const s = await fin.balanceSeries("2026-09", "2026-11");
    expect(s.map((x) => x.balance)).toEqual([0, 1000, 1000]);
  });
});
