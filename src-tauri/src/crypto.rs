//! Backups criptografados com senha.
//!
//! Formato do arquivo `.psyche-enc`:
//! `PSYCHE-ENC\x01` | m_cost (u32 LE, KiB) | t_cost (u32) | p_cost (u32) | sal (16) | nonce (24) | texto cifrado + tag (16)
//!
//! A chave de 32 bytes vem da senha por Argon2id com os parâmetros do cabeçalho; a cifra é
//! XChaCha20-Poly1305 com o cabeçalho inteiro como dado associado (mexer nos parâmetros ou no sal
//! invalida o arquivo). A senha e a chave nunca são gravadas; sem a senha não há recuperação.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{rand_core::RngCore, Aead, KeyInit, OsRng, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use zeroize::Zeroize;

pub const MAGIC: &[u8; 11] = b"PSYCHE-ENC\x01";
const HEADER_LEN: usize = 11 + 12 + 16 + 24;

/// Parâmetros do Argon2id: memória (KiB), iterações e paralelismo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KdfParams {
    pub m_cost: u32,
    pub t_cost: u32,
    pub p_cost: u32,
}

/// Padrão: 64 MiB, 3 passadas, 1 via (recomendação do RFC 9106 para máquinas com pouca memória).
pub const DEFAULT_KDF: KdfParams = KdfParams { m_cost: 64 * 1024, t_cost: 3, p_cost: 1 };

fn derive(password: &str, salt: &[u8], k: KdfParams) -> Result<[u8; 32], String> {
    let params = Params::new(k.m_cost, k.t_cost, k.p_cost, Some(32)).map_err(|e| format!("Parâmetros inválidos: {e}"))?;
    let mut key = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| format!("Falha ao derivar a chave: {e}"))?;
    Ok(key)
}

pub fn encrypt(plain: &[u8], password: &str, k: KdfParams) -> Result<Vec<u8>, String> {
    if password.chars().count() < 8 {
        return Err("A senha precisa ter pelo menos 8 caracteres.".into());
    }
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 24];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);
    let mut header = Vec::with_capacity(HEADER_LEN);
    header.extend_from_slice(MAGIC);
    header.extend_from_slice(&k.m_cost.to_le_bytes());
    header.extend_from_slice(&k.t_cost.to_le_bytes());
    header.extend_from_slice(&k.p_cost.to_le_bytes());
    header.extend_from_slice(&salt);
    header.extend_from_slice(&nonce);
    let mut key = derive(password, &salt, k)?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    key.zeroize();
    let sealed = cipher
        .encrypt(XNonce::from_slice(&nonce), Payload { msg: plain, aad: &header })
        .map_err(|_| "Falha ao cifrar".to_string())?;
    header.extend_from_slice(&sealed);
    Ok(header)
}

pub fn is_encrypted(data: &[u8]) -> bool {
    data.len() >= MAGIC.len() && &data[..MAGIC.len()] == MAGIC
}

pub fn decrypt(data: &[u8], password: &str) -> Result<Vec<u8>, String> {
    if !is_encrypted(data) || data.len() < HEADER_LEN + 16 {
        return Err("Este arquivo não é um backup criptografado do Psyché.".into());
    }
    let u32_at = |i: usize| u32::from_le_bytes(data[i..i + 4].try_into().unwrap());
    let k = KdfParams { m_cost: u32_at(11), t_cost: u32_at(15), p_cost: u32_at(19) };
    // Limites para um arquivo adulterado não pedir memória absurda.
    if k.m_cost > 1024 * 1024 || k.t_cost > 64 || k.p_cost > 16 {
        return Err("Cabeçalho do backup inválido.".into());
    }
    let salt = &data[23..39];
    let nonce = &data[39..63];
    let mut key = derive(password, salt, k)?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    key.zeroize();
    cipher
        .decrypt(XNonce::from_slice(nonce), Payload { msg: &data[HEADER_LEN..], aad: &data[..HEADER_LEN] })
        .map_err(|_| "Senha incorreta ou arquivo danificado.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Parâmetros pequenos só para o teste ser rápido; o app usa DEFAULT_KDF.
    const FAST: KdfParams = KdfParams { m_cost: 256, t_cost: 1, p_cost: 1 };

    #[test]
    fn ida_e_volta() {
        let plain = b"SQLite format 3\0 conteudo de teste".repeat(100);
        let enc = encrypt(&plain, "senha forte 123", FAST).unwrap();
        assert!(is_encrypted(&enc));
        assert_ne!(&enc[HEADER_LEN..HEADER_LEN + 16], &plain[..16]);
        assert_eq!(decrypt(&enc, "senha forte 123").unwrap(), plain);
        // Cada cifragem usa sal e nonce novos.
        assert_ne!(encrypt(&plain, "senha forte 123", FAST).unwrap(), enc);
    }

    #[test]
    fn senha_errada_ou_arquivo_mexido_falham() {
        let enc = encrypt(b"dados", "senha forte 123", FAST).unwrap();
        assert!(decrypt(&enc, "senha errada!!").is_err());
        let mut tampered = enc.clone();
        tampered[15] ^= 1; // t_cost no cabeçalho (dado associado)
        assert!(decrypt(&tampered, "senha forte 123").is_err());
        let mut body = enc.clone();
        let last = body.len() - 1;
        body[last] ^= 1;
        assert!(decrypt(&body, "senha forte 123").is_err());
        assert!(decrypt(b"SQLite format 3\0", "x").is_err());
    }

    #[test]
    fn senha_curta_recusada() {
        assert!(encrypt(b"x", "curta", FAST).is_err());
    }

    #[test]
    fn parametros_padrao_validos() {
        assert!(Params::new(DEFAULT_KDF.m_cost, DEFAULT_KDF.t_cost, DEFAULT_KDF.p_cost, Some(32)).is_ok());
    }
}
