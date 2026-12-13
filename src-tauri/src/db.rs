//! Transações de verdade sobre o pool do `tauri-plugin-sql`.
//!
//! O plugin expõe só `execute` e `select`, e cada chamada pode pegar uma conexão diferente do
//! pool: um `BEGIN` enviado pela interface não protege as instruções seguintes. Este comando
//! pega **uma** conexão, abre a transação nela, executa tudo e faz `COMMIT`. No primeiro erro,
//! a transação é descartada (ROLLBACK) e nada do lote fica gravado.
//!
//! Segurança: a interface já podia executar SQL pelo plugin, então isto não amplia a superfície
//! de ataque; só torna atômico o que já era possível.

use serde::Deserialize;
use serde_json::Value as JsonValue;
use sqlx::sqlite::SqliteArguments;
use sqlx::query::Query;
use sqlx::Sqlite;
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{DbInstances, DbPool};

#[derive(Deserialize)]
pub struct TxStatement {
    sql: String,
    #[serde(default)]
    params: Vec<JsonValue>,
}

/// Liga um parâmetro JSON com o tipo certo. O plugin liga todo número como `f64`; aqui inteiros
/// continuam inteiros (valores em centavos, posições, flags), o que evita `5.0` em colunas TEXT.
fn bind<'q>(query: Query<'q, Sqlite, SqliteArguments<'q>>, value: &JsonValue) -> Result<Query<'q, Sqlite, SqliteArguments<'q>>, String> {
    Ok(match value {
        JsonValue::Null => query.bind(None::<String>),
        JsonValue::Bool(b) => query.bind(i64::from(*b)),
        JsonValue::Number(n) => {
            if let Some(i) = n.as_i64() {
                query.bind(i)
            } else {
                query.bind(n.as_f64().unwrap_or_default())
            }
        }
        JsonValue::String(s) => query.bind(s.clone()),
        _ => return Err("Parâmetro SQL de tipo não suportado (use texto, número ou null)".into()),
    })
}

/// Executa `statements` numa única transação. Devolve as linhas afetadas por instrução.
#[tauri::command]
pub async fn db_tx(app: AppHandle, db: String, statements: Vec<TxStatement>) -> Result<Vec<u64>, String> {
    if statements.is_empty() {
        return Ok(vec![]);
    }
    let pool = {
        let instances = app.state::<DbInstances>();
        let map = instances.0.read().await;
        match map.get(&db) {
            Some(DbPool::Sqlite(pool)) => pool.clone(),
            _ => return Err(format!("Banco não carregado: {db}")),
        }
    };
    run_in_transaction(&pool, &statements).await
}

/// Separado do comando para poder ser testado sem a janela do Tauri.
pub async fn run_in_transaction(pool: &sqlx::Pool<Sqlite>, statements: &[TxStatement]) -> Result<Vec<u64>, String> {
    let mut tx = pool.begin().await.map_err(|e| format!("Não foi possível iniciar a transação: {e}"))?;
    let mut affected = Vec::with_capacity(statements.len());
    for (i, st) in statements.iter().enumerate() {
        let mut query = sqlx::query(&st.sql);
        for p in &st.params {
            query = bind(query, p)?;
        }
        // Em caso de erro, `tx` é descartada ao sair da função, o que faz o ROLLBACK.
        let result = query
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Instrução {} de {} falhou (nada foi gravado): {e}", i + 1, statements.len()))?;
        affected.push(result.rows_affected());
    }
    tx.commit().await.map_err(|e| format!("Falha ao confirmar a transação: {e}"))?;
    Ok(affected)
}

/// Leva para o `.db` tudo o que ainda está no `-wal` e esvazia o `-wal`. Sem isso, copiar ou mover
/// só o `.db` deixaria para trás as gravações mais recentes. Falha se o banco não abrir ou se outra
/// conexão impedir o checkpoint; quem chama decide como preservar o `-wal` nesse caso.
pub async fn checkpoint_file(path: &std::path::Path) -> Result<(), String> {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{ConnectOptions, Connection};
    let mut conn = SqliteConnectOptions::new()
        .filename(path)
        .connect()
        .await
        .map_err(|e| format!("Não foi possível abrir o banco: {e}"))?;
    let result: Result<(i64, i64, i64), _> = sqlx::query_as("PRAGMA wal_checkpoint(TRUNCATE)").fetch_one(&mut conn).await;
    // Fecha antes de avaliar o resultado: no Windows, o arquivo só pode ser movido depois disso.
    let _ = conn.close().await;
    let (busy, _log, _done) = result.map_err(|e| format!("Falha no checkpoint: {e}"))?;
    if busy != 0 {
        return Err("Banco ocupado: o checkpoint não terminou".into());
    }
    Ok(())
}

/// Tabelas comparadas no teste de restauração (lista fixa: nenhum nome vem da interface).
pub const VERIFY_TABLES: [&str; 10] = [
    "items", "tasks", "deadlines", "tags", "relations", "fin_transactions", "study_sessions", "study_cards", "nb_pages", "attachments",
];

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCheck {
    ok: bool,
    quick_check: String,
    counts: std::collections::BTreeMap<String, i64>,
}

/// Abre um backup só para leitura, roda `PRAGMA quick_check` e conta as linhas das tabelas
/// principais. Uma tabela que ainda não existia naquela versão conta como -1.
pub async fn check_backup_file(path: &std::path::Path) -> Result<BackupCheck, String> {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{ConnectOptions, Connection};
    let mut conn = SqliteConnectOptions::new()
        .filename(path)
        .read_only(true)
        .connect()
        .await
        .map_err(|e| format!("Não foi possível abrir o backup: {e}"))?;
    let (quick,): (String,) = sqlx::query_as("PRAGMA quick_check").fetch_one(&mut conn).await.map_err(|e| e.to_string())?;
    let mut counts = std::collections::BTreeMap::new();
    for t in VERIFY_TABLES {
        let n: i64 = sqlx::query_scalar(&format!("SELECT COUNT(*) FROM {t}")).fetch_one(&mut conn).await.unwrap_or(-1);
        counts.insert(t.to_string(), n);
    }
    let _ = conn.close().await;
    Ok(BackupCheck { ok: quick == "ok", quick_check: quick, counts })
}

#[tauri::command]
pub async fn verify_backup(app: AppHandle, name: String) -> Result<BackupCheck, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("backups");
    let rel = std::path::Path::new(&name);
    if name.is_empty() || rel.components().count() != 1 || !name.ends_with(".db") {
        return Err("Nome de backup inválido".into());
    }
    check_backup_file(&dir.join(rel)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn st(sql: &str, params: Vec<JsonValue>) -> TxStatement {
        TxStatement { sql: sql.into(), params }
    }

    async fn pool() -> sqlx::Pool<Sqlite> {
        // Arquivo temporário (e não ":memory:"), para o pool ter várias conexões ao mesmo banco,
        // como no app.
        let path = std::env::temp_dir().join(format!("psyche-tx-{}-{}.db", std::process::id(), rand_suffix()));
        let url = format!("sqlite:{}?mode=rwc", path.display());
        let pool = sqlx::Pool::<Sqlite>::connect(&url).await.unwrap();
        sqlx::query("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL, n INTEGER)").execute(&pool).await.unwrap();
        pool
    }

    fn rand_suffix() -> u128 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
    }

    #[tokio::test]
    async fn commits_everything_and_keeps_integer_types() {
        let pool = pool().await;
        let out = run_in_transaction(
            &pool,
            &[
                st("INSERT INTO t (id, v, n) VALUES (?, ?, ?)", vec![json!(1), json!("a"), json!(500)]),
                st("INSERT INTO t (id, v, n) VALUES (?, ?, ?)", vec![json!(2), json!("b"), json!(null)]),
                st("UPDATE t SET v = 'c'", vec![]),
            ],
        )
        .await
        .unwrap();
        assert_eq!(out, vec![1, 1, 2]);
        let (kind,): (String,) = sqlx::query_as("SELECT typeof(n) FROM t WHERE id = 1").fetch_one(&pool).await.unwrap();
        assert_eq!(kind, "integer");
    }

    #[tokio::test]
    async fn verifies_a_backup_read_only() {
        let path = std::env::temp_dir().join(format!("psyche-verify-{}.db", rand_suffix()));
        let url = format!("sqlite:{}?mode=rwc", path.display());
        let pool = sqlx::Pool::<Sqlite>::connect(&url).await.unwrap();
        sqlx::query("CREATE TABLE items (id TEXT)").execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO items VALUES ('a'), ('b')").execute(&pool).await.unwrap();
        pool.close().await;
        let check = check_backup_file(&path).await.unwrap();
        assert!(check.ok);
        assert_eq!(check.counts["items"], 2);
        assert_eq!(check.counts["tasks"], -1, "tabela ausente nessa versão");
        // Arquivo que não é SQLite: erro, não "ok".
        let junk = std::env::temp_dir().join(format!("psyche-junk-{}.db", rand_suffix()));
        std::fs::write(&junk, b"isto nao e um banco").unwrap();
        assert!(!check_backup_file(&junk).await.map(|c| c.ok).unwrap_or(false));
    }

    #[tokio::test]
    async fn rolls_back_on_any_error() {
        let pool = pool().await;
        let res = run_in_transaction(
            &pool,
            &[
                st("INSERT INTO t (id, v) VALUES (1, 'a')", vec![]),
                st("INSERT INTO t (id, v) VALUES (1, 'duplicado')", vec![]),
            ],
        )
        .await;
        assert!(res.unwrap_err().contains("Instrução 2 de 2"));
        let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM t").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 0, "a primeira instrução não pode ter ficado gravada");
    }
}
