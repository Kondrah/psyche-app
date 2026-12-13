import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, memoryDb } from "./helpers";
import { Db, setDb } from "../src/db/client";
import { migrate, pendingMigrations } from "../src/db/migrate";
import { MIGRATIONS } from "../src/db/migrations";
import { readPragmas } from "../src/db/pragmas";
import * as fin from "../src/db/repositories/finance";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});

const count = async (sql: string) => Number(Object.values((await db.select<Record<string, number>>(sql))[0])[0]);

describe("transações", () => {
  it("tudo ou nada: um erro no meio desfaz as instruções anteriores", async () => {
    await db.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)");
    await expect(
      db.transaction([
        { sql: "INSERT INTO t (id) VALUES (1)" },
        { sql: "INSERT INTO t (id) VALUES (1)" }, // viola a chave primária
      ]),
    ).rejects.toThrow();
    expect(await count("SELECT COUNT(*) FROM t")).toBe(0);
    expect(await db.transaction([{ sql: "INSERT INTO t (id) VALUES (?)", params: [2] }])).toEqual([1]);
  });

  it("migração que falha no meio não deixa rastro e não é marcada como aplicada", async () => {
    const fresh = memoryDb();
    setDb(fresh);
    const broken = [
      ...MIGRATIONS,
      { version: 999, name: "quebrada", statements: ["CREATE TABLE parcial (x INTEGER)", "INSERT INTO tabela_que_nao_existe VALUES (1)"] },
    ];
    await expect(migrate(fresh, broken)).rejects.toThrow();
    const tables = await fresh.select<{ name: string }>("SELECT name FROM sqlite_master WHERE name = 'parcial'");
    expect(tables).toHaveLength(0);
    const { pending, current } = await pendingMigrations(fresh, broken);
    expect(pending.map((m) => m.version)).toEqual([999]);
    expect(current).toBe(Math.max(...MIGRATIONS.map((m) => m.version)));
  });

  it("importação nunca fica pela metade: linha inválida → nenhum lote gravado", async () => {
    const acc = await fin.createAccount({ name: "Corrente" });
    const meta = { fileName: "extrato.csv", storedPath: null, format: "csv", accountId: acc, cardId: null, skipped: 0 };
    await expect(
      fin.recordImport(meta, [
        { kind: "expense", amount: 1000, date: "2026-11-01", description: "ok", accountId: acc },
        { kind: "expense", amount: 0, date: "2026-11-02", description: "valor zero", accountId: acc },
      ]),
    ).rejects.toThrow();
    expect(await count("SELECT COUNT(*) FROM fin_imports")).toBe(0);
    expect(await count("SELECT COUNT(*) FROM fin_transactions")).toBe(0);

    const { importId, imported } = await fin.recordImport(meta, [
      { kind: "expense", amount: 1000, date: "2026-11-01", description: "café", accountId: acc },
      { kind: "expense", amount: 1000, date: "2026-11-01", description: "café", accountId: acc },
    ]);
    expect(imported).toBe(2);
    expect((await fin.listImports())[0].importedCount).toBe(2);
    expect(await fin.undoImport(importId)).toBe(2);
    expect((await fin.listImports())[0].undoneAt).not.toBeNull();
  });

  it("as conexões de teste têm chaves estrangeiras ligadas, como no app", async () => {
    expect((await readPragmas(db)).foreignKeys).toBe(true);
  });
});
