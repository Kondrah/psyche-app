import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { Db, DbError, SqlValue, Statement } from "./client";

export const DB_URL = "sqlite:psyche.db";

/** Implementação de `Db` sobre o plugin SQL do Tauri (sqlx + SQLite no processo Rust). */
export async function openTauriDb(): Promise<Db> {
  let conn: Database;
  try {
    conn = await Database.load(DB_URL);
  } catch (e) {
    throw new DbError("Não foi possível abrir o banco de dados local.", e);
  }
  const wrap = async <T>(sql: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      console.error("SQL falhou:", sql, e);
      throw new DbError(`Erro no banco de dados: ${String(e)}`, e);
    }
  };
  return {
    select: <T>(sql: string, params: SqlValue[] = []) =>
      wrap(sql, () => conn.select<T[]>(sql, params)),
    execute: (sql: string, params: SqlValue[] = []) =>
      wrap(sql, async () => {
        const r = await conn.execute(sql, params);
        return { rowsAffected: r.rowsAffected };
      }),
    // Transação de verdade: o comando Rust `db_tx` pega uma conexão do pool do plugin e roda tudo
    // entre BEGIN e COMMIT nela.
    transaction: (statements: Statement[]) =>
      statements.length === 0
        ? Promise.resolve([])
        : wrap(statements[0].sql, () =>
            invoke<number[]>("db_tx", { db: DB_URL, statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] })) }),
          ),
  };
}
