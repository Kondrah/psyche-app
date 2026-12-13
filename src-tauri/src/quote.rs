//! Cotação do Bitcoin em reais: a única conexão de rede do app.
//!
//! Fica no Rust para a CSP da interface continuar fechada (`connect-src` sem internet). O comando
//! não recebe argumentos e só consulta os endereços fixos abaixo, então a interface não consegue
//! usá-lo para mandar dados para fora. É chamado apenas quando o usuário pede.

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const COINGECKO: &str =
    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl";
const BINANCE: &str = "https://api.binance.com/api/v3/ticker/price?symbol=BTCBRL";
/// A resposta tem dezenas de bytes; o limite evita guardar algo inesperado na memória.
const MAX_BODY: u64 = 64 * 1024;

#[derive(Serialize)]
pub struct Quote {
    /// Centavos de real por 1 BTC.
    cents: i64,
    source: &'static str,
}

type Parser = fn(&Value) -> Option<i64>;

fn to_cents(brl: f64) -> Option<i64> {
    (brl.is_finite() && (1.0..1e12).contains(&brl)).then(|| (brl * 100.0).round() as i64)
}

fn parse_coingecko(v: &Value) -> Option<i64> {
    to_cents(v.get("bitcoin")?.get("brl")?.as_f64()?)
}

fn parse_binance(v: &Value) -> Option<i64> {
    to_cents(v.get("price")?.as_str()?.parse().ok()?)
}

fn get(agent: &ureq::Agent, url: &str) -> Result<Value, String> {
    let mut res = agent.get(url).call().map_err(|e| e.to_string())?;
    let body = res
        .body_mut()
        .with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| e.to_string())?;
    serde_json::from_str(&body).map_err(|e| e.to_string())
}

fn fetch() -> Result<Quote, String> {
    let agent = ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(12)))
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .new_agent();
    let sources: [(&str, &'static str, Parser); 2] = [
        (COINGECKO, "CoinGecko", parse_coingecko),
        (BINANCE, "Binance", parse_binance),
    ];
    for (url, source, parse) in sources {
        match get(&agent, url) {
            Ok(v) => {
                if let Some(cents) = parse(&v) {
                    return Ok(Quote { cents, source });
                }
                eprintln!("Cotação: resposta inesperada de {source}");
            }
            Err(e) => eprintln!("Cotação: {source} falhou: {e}"),
        }
    }
    Err("Não foi possível buscar a cotação. Verifique a internet ou digite o valor.".into())
}

#[tauri::command]
pub async fn btc_quote() -> Result<Quote, String> {
    tauri::async_runtime::spawn_blocking(fetch)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_both_sources_in_cents() {
        assert_eq!(
            parse_coingecko(&json!({"bitcoin": {"brl": 351090}})),
            Some(35_109_000)
        );
        assert_eq!(
            parse_binance(&json!({"symbol": "BTCBRL", "price": "352261.55000000"})),
            Some(35_226_155)
        );
    }

    #[test]
    fn rejects_unexpected_values() {
        assert_eq!(
            parse_coingecko(&json!({"status": {"error_code": 429}})),
            None
        );
        assert_eq!(parse_coingecko(&json!({"bitcoin": {"brl": 0}})), None);
        assert_eq!(parse_binance(&json!({"price": "NaN"})), None);
        assert_eq!(parse_binance(&json!({"price": "-5"})), None);
    }

    /// Consulta real: `cargo test --lib quote -- --ignored`.
    #[test]
    #[ignore]
    fn fetches_a_live_quote() {
        let q = fetch().expect("cotação");
        println!("{} {}", q.source, q.cents);
        assert!(q.cents > 0);
    }
}
