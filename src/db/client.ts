/**
 * Abstração mínima do banco. A aplicação usa o plugin SQL do Tauri; os testes usam o
 * SQLite embutido do Node (`node:sqlite`). Como os repositórios dependem só desta
 * interface, a mesma lógica de negócio e as mesmas migrações são testadas sem a janela.
 *
 * Parâmetros sempre posicionais com `?` — suportado pelos dois lados.
 */
export type SqlValue = string | number | null;

/** Uma instrução de uma transação. */
export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export interface Db {
  select<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<{ rowsAffected: number }>;
  /**
   * Executa todas as instruções numa única transação, na mesma conexão: ou todas são gravadas,
   * ou nenhuma (ROLLBACK no primeiro erro). Devolve as linhas afetadas por instrução.
   *
   * Necessário porque o plugin SQL usa um pool: `BEGIN` e `COMMIT` enviados por `execute`
   * podem cair em conexões diferentes.
   */
  transaction(statements: Statement[]): Promise<number[]>;
}

export class DbError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "DbError";
  }
}

let current: Db | null = null;

export function setDb(db: Db): void {
  current = db;
}

export function getDb(): Db {
  if (!current) throw new DbError("Banco de dados ainda não foi inicializado.");
  return current;
}
