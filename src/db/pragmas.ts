import { Db } from "./client";

/**
 * Configuração das conexões do pool (sqlx cria cada uma com os mesmos padrões):
 * - foreign_keys = ON   (sqlx liga em toda conexão; cascatas e SET NULL dependem disso)
 * - busy_timeout = 5000 (sqlx: 5 s esperando outra conexão liberar o banco)
 * - journal_mode = WAL e synchronous = FULL (medidos no app; o código do app não define nenhum dos
 *   dois). Em WAL, as últimas gravações podem estar só no arquivo -wal, então nunca copie ou mova
 *   apenas o .db: os backups usam VACUUM INTO, e a restauração faz um checkpoint antes de guardar o
 *   banco atual (ver `preserve_current_db` em commands.rs).
 *
 * Como cada PRAGMA vale por conexão, uma consulta lê uma conexão qualquer do pool; o teste do
 * comando db_tx e os padrões do sqlx garantem as demais. Aqui só registramos e avisamos.
 */
export interface PragmaReport {
  foreignKeys: boolean;
  journalMode: string;
  busyTimeoutMs: number;
  synchronous: number;
}

export async function readPragmas(db: Db): Promise<PragmaReport> {
  const one = async <T,>(sql: string) => Object.values((await db.select<Record<string, T>>(sql))[0] ?? {})[0];
  return {
    foreignKeys: Number(await one<number>("PRAGMA foreign_keys")) === 1,
    journalMode: String(await one<string>("PRAGMA journal_mode")).toLowerCase(),
    busyTimeoutMs: Number(await one<number>("PRAGMA busy_timeout")),
    synchronous: Number(await one<number>("PRAGMA synchronous")),
  };
}

export async function checkConnectionPragmas(db: Db): Promise<PragmaReport> {
  const p = await readPragmas(db);
  if (!p.foreignKeys) console.warn("SQLite: foreign_keys desligado nesta conexão; exclusões em cascata não funcionarão.");
  if (p.busyTimeoutMs < 1000) console.warn(`SQLite: busy_timeout baixo (${p.busyTimeoutMs} ms).`);
  return p;
}
