import { DatabaseSync } from "node:sqlite";
import { Db, setDb, SqlValue, Statement } from "../src/db/client";
import { migrate } from "../src/db/migrate";

/** Banco em memória com a mesma interface `Db` usada pelo app. */
export function memoryDb(): Db {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  return {
    async select<T>(sql: string, params: SqlValue[] = []) {
      return sqlite.prepare(sql).all(...params) as T[];
    },
    async execute(sql: string, params: SqlValue[] = []) {
      if (params.length === 0 && /BEGIN[\s\S]*END\s*$/i.test(sql.trim())) {
        sqlite.exec(sql);
        return { rowsAffected: 0 };
      }
      const r = sqlite.prepare(sql).run(...params);
      return { rowsAffected: Number(r.changes) };
    },
    // Mesmo contrato do comando Rust `db_tx`: tudo ou nada.
    async transaction(statements: Statement[]) {
      if (statements.length === 0) return [];
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => {
          if (!s.params?.length && /BEGIN[\s\S]*END\s*$/i.test(s.sql.trim())) {
            sqlite.exec(s.sql);
            return 0;
          }
          return Number(sqlite.prepare(s.sql).run(...(s.params ?? [])).changes);
        });
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export async function freshDb(): Promise<Db> {
  const db = memoryDb();
  setDb(db);
  await migrate(db);
  return db;
}
