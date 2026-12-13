import { Db } from "./client";
import { Migration, MIGRATIONS } from "./migrations";

export interface MigrationReport {
  applied: number[];
  current: number;
}

const ENSURE_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`;

/** Migrações ainda não aplicadas, em ordem. Não altera o banco além de garantir a tabela de controle. */
export async function pendingMigrations(db: Db, migrations: Migration[] = MIGRATIONS): Promise<{ pending: Migration[]; current: number }> {
  await db.execute(ENSURE_TABLE);
  const rows = await db.select<{ version: number }>("SELECT version FROM schema_migrations");
  const done = new Set(rows.map((r) => Number(r.version)));
  return {
    pending: [...migrations].sort((a, b) => a.version - b.version).filter((m) => !done.has(m.version)),
    current: Math.max(0, ...done),
  };
}

/**
 * Aplica as migrações pendentes. Cada uma roda numa transação junto com o seu registro em
 * `schema_migrations`: ou a migração inteira entra, ou o banco fica exatamente como estava.
 * (Antes de chamar isto num banco existente, a inicialização faz um backup; ver main.tsx.)
 */
export async function migrate(db: Db, migrations: Migration[] = MIGRATIONS): Promise<MigrationReport> {
  const { pending, current } = await pendingMigrations(db, migrations);
  const applied: number[] = [];
  for (const m of pending) {
    await db.transaction([
      ...m.statements.map((sql) => ({ sql })),
      {
        sql: "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
        params: [m.version, m.name, new Date().toISOString()],
      },
    ]);
    applied.push(m.version);
  }
  return { applied, current: Math.max(current, ...applied) };
}
