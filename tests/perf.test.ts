/**
 * Teste de desempenho com um banco grande, gerado só aqui (nunca no app): 10 mil itens,
 * 50 mil movimentações, além de tarefas, sessões e cartões. Mede busca, Semana e Relatórios.
 *
 * Opcional, porque gera muitos dados: `npm run test:perf` (PERF=1). Os tempos são do SQLite do
 * Node; no app (sqlx) a ordem de grandeza é a mesma.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { getDb, Statement } from "../src/db/client";
import { searchAll } from "../src/db/repositories/search";
import { agendaBetween } from "../src/db/repositories/agenda";
import { tasksBetween, overdueTasks, undatedTasks } from "../src/db/repositories/tasks";
import { deadlinesBetween } from "../src/db/repositories/deadlines";
import * as fin from "../src/db/repositories/finance";
import { addDays, startOfWeek, today } from "../src/lib/dates";
import { addMonths, currentMonth } from "../src/lib/finance";
import { timelineBetween } from "../src/db/repositories/timeline";
import { constancy } from "../src/db/repositories/seasons";

const LIMIT_MS = 200;
const WORDS = "verdade bondade beleza ordem razão memória vontade graça natureza virtude prudência justiça fortaleza temperança caridade esperança fé estudo".split(" ");
const pick = (i: number, n = 1) => Array.from({ length: n }, (_, k) => WORDS[(i * 7 + k * 13) % WORDS.length]).join(" ");

async function seed() {
  const db = getDb();
  const now = new Date().toISOString();
  const acc = await fin.createAccount({ name: "Corrente" });
  const card = await fin.createCard({ name: "Cartão", closingDay: 25, dueDay: 5, paymentAccountId: acc });
  const cats = (await fin.listFinCategories("expense")).map((c) => c.id);
  const batch = async (stmts: Statement[]) => {
    for (let i = 0; i < stmts.length; i += 2000) await db.transaction(stmts.slice(i, i + 2000));
  };
  const kinds = ["note", "knowledge", "document", "prayer"];
  await batch(
    Array.from({ length: 10_000 }, (_, i) => ({
      sql: "INSERT INTO items (id, kind, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      params: [`it${i}`, kinds[i % 4], `${pick(i, 2)} ${i}`, `${pick(i + 1, 40)}\n\n${pick(i + 2, 60)}`, now, now],
    })),
  );
  const start = new Date();
  start.setFullYear(start.getFullYear() - 3);
  await batch(
    Array.from({ length: 50_000 }, (_, i) => {
      const d = new Date(start.getTime() + (i / 50_000) * 3 * 365 * 86_400_000).toISOString().slice(0, 10);
      const onCard = i % 3 === 0;
      return {
        sql: `INSERT INTO fin_transactions (id, kind, status, amount, date, ref_month, description, category_id, account_id, card_id, created_at, updated_at)
              VALUES (?, ?, 'cleared', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [`tx${i}`, i % 10 === 0 ? "income" : "expense", 1000 + (i % 50_000), d, d.slice(0, 7), `compra ${pick(i)}`, cats[i % cats.length], onCard ? null : acc, onCard ? card : null, now, now],
      };
    }),
  );
  const t = today();
  await batch(
    Array.from({ length: 3000 }, (_, i) => ({
      sql: "INSERT INTO tasks (id, title, due_date, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      params: [`tk${i}`, `tarefa ${pick(i, 3)}`, i % 5 === 0 ? null : addDays(t, (i % 120) - 60), i % 4, now, now],
    })),
  );
}

/** Mediana de 5 execuções, depois de aquecer o cache (como numa tela já aberta). A mediana evita
 * que uma pausa do coletor de lixo do Node, logo depois de gerar os dados, conte como lentidão. */
const time = async <T>(label: string, fn: () => Promise<T>) => {
  await fn();
  const runs: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await fn();
    runs.push(performance.now() - t0);
  }
  const ms = runs.sort((a, b) => a - b)[2];
  console.log(`${label.padEnd(28)} ${ms.toFixed(1)} ms (máx. ${runs[4].toFixed(1)})`);
  return ms;
};

describe.skipIf(!process.env.PERF)("desempenho com banco grande", () => {
  beforeAll(async () => {
    await freshDb();
    await seed();
  }, 300_000);

  it("busca global", async () => {
    expect(await time("busca: 'virtude'", () => searchAll("virtude", 40))).toBeLessThan(LIMIT_MS);
    expect(await time("busca: 'temper just'", () => searchAll("temper just", 40))).toBeLessThan(LIMIT_MS);
  });

  it("Semana", async () => {
    const s = startOfWeek(today());
    const e = addDays(s, 6);
    if (process.env.PERF === "probe") {
      await time("  tasksBetween", () => tasksBetween(s, e));
      await time("  undatedTasks", () => undatedTasks());
      await time("  overdueTasks", () => overdueTasks(s));
      await time("  agendaBetween", () => agendaBetween(s, e));
      await time("  fin.upcoming", () => fin.upcoming(45));
    }
    const ms = await time("semana (tarefas+agenda)", async () => {
      await Promise.all([tasksBetween(s, e), deadlinesBetween(`${s}T00:00`, `${addDays(e, 1)}T00:00`), undatedTasks(), overdueTasks(s), agendaBetween(s, e)]);
    });
    expect(ms).toBeLessThan(LIMIT_MS);
  });

  it("Relatórios do Tesouro (12 meses)", async () => {
    const to = currentMonth();
    const from = addMonths(to, -11);
    const ms = await time("relatórios (12 meses)", async () => {
      await Promise.all([fin.monthlyTotals(from, to), fin.categoryTotals(from, to), fin.categoryTotals(from, to, "income"), fin.cardTotals(from, to), fin.monthsWithData(), fin.balanceSeries(from, to)]);
    });
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(await time("saldos das contas", () => fin.accountBalances())).toBeLessThan(LIMIT_MS);
  });

  it("Linha da vida (ano) e mapa de constância", async () => {
    const y = today().slice(0, 4);
    expect(await time("linha da vida (ano)", () => timelineBetween(`${y}-01-01`, `${y}-12-31`, { bigExpense: 30000 }))).toBeLessThan(LIMIT_MS);
    expect(await time("mapa de constância (ano)", () => constancy(`${y}-01-01`, `${y}-12-31`))).toBeLessThan(LIMIT_MS);
  });

  // Gravações: o autosave reindexa a página a cada pausa na digitação. Com o índice por rowid
  // (v26) o custo não depende mais do tamanho do acervo.
  it("gravação de uma página (autosave) com o índice cheio", async () => {
    const [row] = await getDb().select<{ id: string }>("SELECT id FROM items LIMIT 1 OFFSET 5000");
    let n = 0;
    const ms = await time("autosave de 1 página", () =>
      getDb().execute("UPDATE items SET content = ?, updated_at = ? WHERE id = ?", [`texto novo ${n++} `.repeat(200), new Date().toISOString(), row.id]),
    );
    expect(ms).toBeLessThan(5);
  });
});
