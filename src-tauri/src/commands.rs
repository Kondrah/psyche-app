//! Comandos nativos expostos à interface.
//!
//! Princípio de segurança: a interface web nunca recebe acesso genérico ao sistema de
//! arquivos. Toda escolha de caminho acontece em diálogos nativos abertos aqui no Rust,
//! e os arquivos gerenciados pelo app só podem ser lidos/apagados dentro das pastas
//! `files/`, `covers/` e `backups/` do diretório de dados.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

pub const DB_FILE: &str = "psyche.db";
const RESTORE_FILE: &str = "restore-pending.db";

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(context: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{context}: {e}")
}

fn data_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(err("Diretório de dados indisponível"))?;
    fs::create_dir_all(&dir).map_err(err("Não foi possível criar o diretório de dados"))?;
    Ok(dir)
}

fn sub_dir(app: &AppHandle, name: &str) -> CmdResult<PathBuf> {
    let dir = data_dir(app)?.join(name);
    fs::create_dir_all(&dir).map_err(err("Não foi possível criar a pasta"))?;
    Ok(dir)
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// Remove caracteres inválidos em nomes de arquivo do Windows.
pub fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').trim();
    let limited: String = trimmed.chars().take(120).collect();
    if limited.is_empty() {
        "sem-titulo".to_string()
    } else {
        limited
    }
}

/// Resolve um caminho relativo salvo no banco garantindo que ele permaneça dentro de `base`.
fn resolve_inside(base: &Path, relative: &str) -> CmdResult<PathBuf> {
    let rel = Path::new(relative);
    // Precisa nomear algo dentro da pasta: vazio resolveria para a própria pasta.
    if relative.trim().is_empty()
        || rel.is_absolute()
        || rel
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("Caminho de arquivo inválido".into());
    }
    let full = base.join(rel);
    let canonical_base = base.canonicalize().map_err(err("Pasta inválida"))?;
    let canonical = full
        .canonicalize()
        .map_err(err("Arquivo não encontrado"))?;
    if !canonical.starts_with(&canonical_base) {
        return Err("Caminho fora da pasta permitida".into());
    }
    Ok(canonical)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDirInfo {
    data_dir: String,
    db_path: String,
    files_dir: String,
    covers_dir: String,
    backups_dir: String,
}

#[tauri::command]
pub fn data_dir_info(app: AppHandle) -> CmdResult<DataDirInfo> {
    let dir = data_dir(&app)?;
    Ok(DataDirInfo {
        db_path: dir.join(DB_FILE).to_string_lossy().into(),
        files_dir: sub_dir(&app, "files")?.to_string_lossy().into(),
        covers_dir: sub_dir(&app, "covers")?.to_string_lossy().into(),
        backups_dir: sub_dir(&app, "backups")?.to_string_lossy().into(),
        data_dir: dir.to_string_lossy().into(),
    })
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle) -> CmdResult<()> {
    let dir = data_dir(&app)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(err("Não foi possível abrir a pasta"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFile {
    stored_path: String,
    original_name: String,
    extension: String,
    size: u64,
}

fn copy_into(app: &AppHandle, folder: &str, source: &Path) -> CmdResult<ImportedFile> {
    let original_name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "arquivo".into());
    let extension = source
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let stored_name = format!("{}-{}", now_millis(), sanitize_file_name(&original_name));
    let target = sub_dir(app, folder)?.join(&stored_name);
    let size = fs::copy(source, &target).map_err(err("Falha ao copiar o arquivo"))?;
    Ok(ImportedFile {
        stored_path: stored_name,
        original_name,
        extension,
        size,
    })
}

#[tauri::command]
pub async fn import_attachment(app: AppHandle) -> CmdResult<Option<ImportedFile>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Importar arquivo para Documentos")
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(err("Caminho inválido"))?;
    copy_into(&app, "files", &path).map(Some)
}

/// Extrato ou fatura para o Tesouro. O original é preservado em `files/` (para auditoria da
/// importação) e a interface lê o conteúdo só por `read_stored_file`.
#[tauri::command]
pub async fn import_finance_file(app: AppHandle) -> CmdResult<Option<ImportedFile>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Importar extrato ou fatura")
        .add_filter("Extratos e faturas", &["csv", "ofx", "qfx", "xlsx", "pdf", "txt"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(err("Caminho inválido"))?;
    copy_into(&app, "files", &path).map(Some)
}

/// Arquivo importado para Documentos, com o que é preciso para detectar duplicatas e mostrar
/// metadados: impressão digital do conteúdo (SHA-256) e data de modificação do original.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentImport {
    stored_path: String,
    original_name: String,
    extension: String,
    size: u64,
    sha256: String,
    modified_ms: Option<u128>,
}

fn sha256_of(path: &Path) -> CmdResult<String> {
    use sha2::{Digest, Sha256};
    let mut file = fs::File::open(path).map_err(err("Não foi possível ler o arquivo"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = file.read(&mut buf).map_err(err("Falha ao ler o arquivo"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn modified_ms(path: &Path) -> Option<u128> {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
}

/// Seleção de um ou mais arquivos para Documentos. Os originais não são alterados: o app guarda
/// uma cópia em `files/` e calcula o SHA-256 da cópia.
#[tauri::command]
pub async fn import_documents(app: AppHandle) -> CmdResult<Vec<DocumentImport>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Importar documentos")
        .blocking_pick_files();
    let Some(picked) = picked else { return Ok(vec![]) };
    let mut out = Vec::new();
    for p in picked {
        let path = p.into_path().map_err(err("Caminho inválido"))?;
        let modified = modified_ms(&path);
        let f = copy_into(&app, "files", &path)?;
        let target = resolve_inside(&sub_dir(&app, "files")?, &f.stored_path)?;
        out.push(DocumentImport {
            sha256: sha256_of(&target)?,
            stored_path: f.stored_path,
            original_name: f.original_name,
            extension: f.extension,
            size: f.size,
            modified_ms: modified,
        });
    }
    Ok(out)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredFileState {
    stored_path: String,
    exists: bool,
    size: Option<u64>,
}

/// Verificação de integridade: quais arquivos guardados ainda existem na pasta do app.
#[tauri::command]
pub fn check_stored_files(app: AppHandle, stored_paths: Vec<String>) -> CmdResult<Vec<StoredFileState>> {
    let base = sub_dir(&app, "files")?;
    Ok(stored_paths
        .into_iter()
        .map(|p| {
            let meta = resolve_inside(&base, &p).ok().and_then(|path| fs::metadata(path).ok());
            StoredFileState { exists: meta.is_some(), size: meta.map(|m| m.len()), stored_path: p }
        })
        .collect())
}

/// SHA-256 de um arquivo já guardado (para documentos importados antes desta versão).
#[tauri::command]
pub fn hash_stored_file(app: AppHandle, stored_path: String) -> CmdResult<String> {
    sha256_of(&resolve_inside(&sub_dir(&app, "files")?, &stored_path)?)
}

/// Os primeiros bytes de um arquivo dizem o que ele é, independentemente da extensão.
pub fn is_pdf_header(head: &[u8]) -> bool {
    // Só BOM e espaços podem vir antes da assinatura. Aceitar qualquer coisa no primeiro 1 KB deixaria
    // passar um HTML com "%PDF-" num comentário, que o quadro exibiria como página, com scripts.
    let head = head.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(head);
    let start = head.iter().position(|b| !b.is_ascii_whitespace()).unwrap_or(head.len());
    head[start..].starts_with(b"%PDF-")
}

/// Confere se um arquivo guardado é mesmo um PDF antes de exibi-lo num quadro (iframe). Um
/// "relatorio.pdf" que na verdade é HTML não pode ser aberto lá, onde executaria scripts.
#[tauri::command]
pub fn is_stored_pdf(app: AppHandle, stored_path: String) -> CmdResult<bool> {
    let path = resolve_inside(&sub_dir(&app, "files")?, &stored_path)?;
    let mut head = vec![0u8; 1029];
    let mut file = fs::File::open(path).map_err(err("Não foi possível ler o arquivo"))?;
    let n = file.read(&mut head).map_err(err("Falha ao ler o arquivo"))?;
    Ok(is_pdf_header(&head[..n]))
}

/// Limite de leitura: extratos e documentos maiores que isso não são processados na interface.
const MAX_READ_BYTES: u64 = 40 * 1024 * 1024;

/// Devolve os bytes de um arquivo que já está dentro de `files/` (nunca de outro lugar).
#[tauri::command]
pub fn read_stored_file(app: AppHandle, stored_path: String) -> CmdResult<tauri::ipc::Response> {
    let path = resolve_inside(&sub_dir(&app, "files")?, &stored_path)?;
    let size = fs::metadata(&path).map_err(err("Arquivo não encontrado"))?.len();
    if size > MAX_READ_BYTES {
        return Err("Arquivo grande demais para leitura (limite de 40 MB)".into());
    }
    let bytes = fs::read(&path).map_err(err("Não foi possível ler o arquivo"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn import_cover(app: AppHandle) -> CmdResult<Option<String>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Escolher imagem de capa")
        .add_filter("Imagens", &["png", "jpg", "jpeg", "webp", "gif"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(err("Caminho inválido"))?;
    copy_into(&app, "covers", &path).map(|f| Some(f.stored_path))
}

#[tauri::command]
pub fn open_attachment(app: AppHandle, stored_path: String) -> CmdResult<()> {
    let path = resolve_inside(&sub_dir(&app, "files")?, &stored_path)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(err("Não foi possível abrir o arquivo"))
}

#[tauri::command]
pub fn reveal_attachment(app: AppHandle, stored_path: String) -> CmdResult<()> {
    let path = resolve_inside(&sub_dir(&app, "files")?, &stored_path)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(err("Não foi possível mostrar o arquivo"))
}

#[tauri::command]
pub fn delete_attachment(app: AppHandle, stored_path: String) -> CmdResult<()> {
    match resolve_inside(&sub_dir(&app, "files")?, &stored_path) {
        Ok(path) => fs::remove_file(path).map_err(err("Não foi possível apagar o arquivo")),
        // Arquivo já ausente: nada a fazer.
        Err(_) => Ok(()),
    }
}

#[tauri::command]
pub async fn save_text_file(
    app: AppHandle,
    default_name: String,
    content: String,
    filter_name: String,
    extension: String,
) -> CmdResult<Option<String>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Salvar arquivo")
        .set_file_name(sanitize_file_name(&default_name))
        .add_filter(filter_name, &[extension.as_str()])
        .blocking_save_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(err("Caminho inválido"))?;
    fs::write(&path, content).map_err(err("Falha ao salvar"))?;
    Ok(Some(path.to_string_lossy().into()))
}

#[derive(Deserialize)]
pub struct MarkdownFile {
    folder: String,
    name: String,
    content: String,
}

#[tauri::command]
pub async fn export_markdown(app: AppHandle, files: Vec<MarkdownFile>) -> CmdResult<Option<String>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Escolha a pasta de destino da exportação")
        .blocking_pick_folder();
    let Some(picked) = picked else { return Ok(None) };
    let base = picked
        .into_path()
        .map_err(err("Caminho inválido"))?
        .join(format!("Psyche-export-{}", now_millis()));
    fs::create_dir_all(&base).map_err(err("Falha ao criar a pasta"))?;

    let mut used: HashSet<PathBuf> = HashSet::new();
    for file in files {
        let folder = base.join(sanitize_file_name(&file.folder));
        fs::create_dir_all(&folder).map_err(err("Falha ao criar a pasta"))?;
        let stem = sanitize_file_name(&file.name);
        let mut target = folder.join(format!("{stem}.md"));
        let mut n = 2;
        while used.contains(&target) {
            target = folder.join(format!("{stem} ({n}).md"));
            n += 1;
        }
        fs::write(&target, file.content).map_err(err("Falha ao escrever arquivo"))?;
        used.insert(target);
    }
    Ok(Some(base.to_string_lossy().into()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    name: String,
    size: u64,
    modified_ms: u128,
}

#[tauri::command]
pub fn list_backups(app: AppHandle) -> CmdResult<Vec<BackupInfo>> {
    let dir = sub_dir(&app, "backups")?;
    let mut list: Vec<BackupInfo> = fs::read_dir(dir)
        .map_err(err("Falha ao listar backups"))?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().is_some_and(|x| x == "db"))
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let modified_ms = meta
                .modified()
                .ok()?
                .duration_since(UNIX_EPOCH)
                .ok()?
                .as_millis();
            Some(BackupInfo {
                name: e.file_name().to_string_lossy().into(),
                size: meta.len(),
                modified_ms,
            })
        })
        .collect();
    list.sort_by_key(|b| std::cmp::Reverse(b.modified_ms));
    Ok(list)
}

/// Converte dias desde 1970-01-01 em (ano, mês). Algoritmo de calendário civil (Howard Hinnant).
fn year_month(days: i64) -> (i64, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400 + i64::from(m <= 2);
    (y, m)
}

/// Retenção avô-pai-filho (7 diários, 4 semanais, 12 mensais). Recebe os instantes (ms) dos
/// backups automáticos e devolve os índices a manter. Sempre mantém o mais recente de cada
/// semana/mês, para que uma corrupção percebida tarde ainda tenha uma cópia limpa para trás.
pub fn retention_keep(times_ms: &[u128], daily: usize, weekly: usize, monthly: usize) -> HashSet<usize> {
    let mut order: Vec<usize> = (0..times_ms.len()).collect();
    order.sort_by_key(|&i| std::cmp::Reverse(times_ms[i]));
    let mut keep: HashSet<usize> = order.iter().take(daily).copied().collect();
    let day = |i: usize| (times_ms[i] / 86_400_000) as i64;
    let mut weeks_seen: Vec<i64> = Vec::new();
    let mut months_seen: Vec<(i64, u32)> = Vec::new();
    for &i in &order {
        // Semanas começando na segunda-feira (1970-01-01 foi quinta: +3).
        let week = (day(i) + 3).div_euclid(7);
        if !weeks_seen.contains(&week) && weeks_seen.len() < weekly {
            weeks_seen.push(week);
            keep.insert(i);
        }
        let ym = year_month(day(i));
        if !months_seen.contains(&ym) && months_seen.len() < monthly {
            months_seen.push(ym);
            keep.insert(i);
        }
    }
    keep
}

/// Rotação dos backups automáticos: 7 diários + 4 semanais + 12 mensais. Backups manuais e os
/// de antes de migrar/restaurar nunca são apagados aqui.
#[tauri::command]
pub fn prune_backups(app: AppHandle, daily: usize, weekly: usize, monthly: usize) -> CmdResult<usize> {
    let dir = sub_dir(&app, "backups")?;
    let autos: Vec<BackupInfo> = list_backups(app)?
        .into_iter()
        .filter(|b| b.name.starts_with("auto-"))
        .collect();
    let times: Vec<u128> = autos.iter().map(|b| b.modified_ms).collect();
    let keep = retention_keep(&times, daily, weekly, monthly);
    let mut removed = 0;
    for (i, b) in autos.iter().enumerate() {
        if !keep.contains(&i) && fs::remove_file(dir.join(&b.name)).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/* ───────────── Segundo local de backup ─────────────
 *
 * Backups no mesmo disco não sobrevivem a uma falha do disco. A pasta extra (pendrive, outro
 * disco, OneDrive…) é escolhida só por diálogo nativo e guardada aqui no Rust: a interface nunca
 * envia um caminho. As cópias são arquivos fechados, então podem ficar numa pasta sincronizada.
 */
const MIRROR_FILE: &str = "backup-mirror.txt";

fn mirror_dir_path(app: &AppHandle) -> Option<PathBuf> {
    let p = fs::read_to_string(data_dir(app).ok()?.join(MIRROR_FILE)).ok()?;
    let p = PathBuf::from(p.trim());
    if p.as_os_str().is_empty() { None } else { Some(p) }
}

#[tauri::command]
pub fn backup_mirror_info(app: AppHandle) -> Option<String> {
    mirror_dir_path(&app).map(|p| p.to_string_lossy().into())
}

#[tauri::command]
pub async fn choose_backup_mirror(app: AppHandle) -> CmdResult<Option<String>> {
    let picked = app.dialog().file().set_title("Pasta para uma segunda cópia dos backups").blocking_pick_folder();
    let Some(picked) = picked else { return Ok(None) };
    let base = picked.into_path().map_err(err("Caminho inválido"))?.join("Psyche-backups");
    fs::create_dir_all(&base).map_err(err("Não foi possível criar a pasta"))?;
    // A pasta do app não serve como "segundo local".
    if base.canonicalize().ok().zip(data_dir(&app)?.canonicalize().ok()).is_some_and(|(b, d)| b.starts_with(d)) {
        return Err("Escolha uma pasta fora da pasta de dados do app".into());
    }
    fs::write(data_dir(&app)?.join(MIRROR_FILE), base.to_string_lossy().as_bytes()).map_err(err("Falha ao salvar a escolha"))?;
    Ok(Some(base.to_string_lossy().into()))
}

#[tauri::command]
pub fn clear_backup_mirror(app: AppHandle) -> CmdResult<()> {
    let f = data_dir(&app)?.join(MIRROR_FILE);
    if f.exists() {
        fs::remove_file(f).map_err(err("Falha ao remover a escolha"))?;
    }
    Ok(())
}

/// Copia o backup `name` (e a cópia dos arquivos) para o segundo local, se houver, e aplica a
/// mesma retenção 7/4/12 aos automáticos de lá. Devolve false se não houver segundo local.
#[tauri::command]
pub fn mirror_backup(app: AppHandle, name: String) -> CmdResult<bool> {
    let Some(dst) = mirror_dir_path(&app) else { return Ok(false) };
    if !dst.is_dir() {
        return Err(format!("Segundo local indisponível ({}). O pendrive ou disco está conectado?", dst.display()));
    }
    let backups = sub_dir(&app, "backups")?;
    let src = resolve_inside(&backups, &name)?;
    let tmp = dst.join(format!("{name}.partial"));
    fs::copy(&src, &tmp).map_err(err("Falha ao copiar para o segundo local"))?;
    fs::rename(&tmp, dst.join(&name)).map_err(err("Falha ao copiar para o segundo local"))?;
    let store = backups.join(FILE_STORE);
    for folder in MIRRORED {
        let from = store.join(folder);
        if from.is_dir() {
            mirror_dir(&from, &dst.join(FILE_STORE).join(folder)).map_err(err("Falha ao copiar os arquivos"))?;
        }
    }
    // Retenção no segundo local (só os automáticos).
    let mut autos: Vec<(PathBuf, u128)> = fs::read_dir(&dst)
        .map_err(err("Falha ao listar o segundo local"))?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with("auto-") && e.path().extension().is_some_and(|x| x == "db"))
        .filter_map(|e| Some((e.path(), e.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis())))
        .collect();
    autos.sort_by_key(|a| std::cmp::Reverse(a.1));
    let keep = retention_keep(&autos.iter().map(|a| a.1).collect::<Vec<_>>(), 7, 4, 12);
    for (i, (p, _)) in autos.iter().enumerate() {
        if !keep.contains(&i) {
            let _ = fs::remove_file(p);
        }
    }
    Ok(true)
}

#[tauri::command]
pub async fn save_backup_copy(app: AppHandle, name: String) -> CmdResult<Option<String>> {
    let source = resolve_inside(&sub_dir(&app, "backups")?, &name)?;
    let picked = app
        .dialog()
        .file()
        .set_title("Salvar cópia do backup")
        .set_file_name(&name)
        .add_filter("Banco SQLite", &["db"])
        .blocking_save_file();
    let Some(picked) = picked else { return Ok(None) };
    let target = picked.into_path().map_err(err("Caminho inválido"))?;
    fs::copy(source, &target).map_err(err("Falha ao copiar o backup"))?;
    Ok(Some(target.to_string_lossy().into()))
}

fn is_sqlite_file(path: &Path) -> bool {
    let mut header = [0u8; 16];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut header))
        .map(|_| &header == b"SQLite format 3\0")
        .unwrap_or(false)
}

fn stage_restore(app: &AppHandle, source: &Path) -> CmdResult<()> {
    if !is_sqlite_file(source) {
        return Err("O arquivo escolhido não é um banco SQLite válido".into());
    }
    fs::copy(source, data_dir(app)?.join(RESTORE_FILE)).map_err(err("Falha ao preparar restauração"))?;
    Ok(())
}

#[tauri::command]
pub async fn schedule_restore_from_file(app: AppHandle) -> CmdResult<bool> {
    let picked = app
        .dialog()
        .file()
        .set_title("Escolher backup para restaurar")
        .add_filter("Banco SQLite", &["db"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(false) };
    let path = picked.into_path().map_err(err("Caminho inválido"))?;
    stage_restore(&app, &path)?;
    Ok(true)
}

/// Salva uma cópia criptografada (senha → Argon2id → XChaCha20-Poly1305) de um backup, num lugar
/// escolhido pelo diálogo nativo. A senha só existe na memória durante a chamada.
#[tauri::command]
pub async fn save_encrypted_backup(app: AppHandle, name: String, password: String) -> CmdResult<Option<String>> {
    let source = resolve_inside(&sub_dir(&app, "backups")?, &name)?;
    let plain = fs::read(&source).map_err(err("Falha ao ler o backup"))?;
    let sealed = crate::crypto::encrypt(&plain, &password, crate::crypto::DEFAULT_KDF)?;
    let suggested = format!("{}.psyche-enc", name.trim_end_matches(".db"));
    let picked = app
        .dialog()
        .file()
        .set_title("Salvar backup criptografado")
        .set_file_name(&suggested)
        .add_filter("Backup criptografado do Psyché", &["psyche-enc"])
        .blocking_save_file();
    let Some(picked) = picked else { return Ok(None) };
    let target = picked.into_path().map_err(err("Caminho inválido"))?;
    fs::write(&target, sealed).map_err(err("Falha ao gravar o arquivo"))?;
    Ok(Some(target.to_string_lossy().into()))
}

/// Escolhe um backup criptografado, decifra com a senha e agenda a restauração (como um .db).
#[tauri::command]
pub async fn schedule_restore_from_encrypted(app: AppHandle, password: String) -> CmdResult<bool> {
    let picked = app
        .dialog()
        .file()
        .set_title("Escolher backup criptografado")
        .add_filter("Backup criptografado do Psyché", &["psyche-enc"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(false) };
    let path = picked.into_path().map_err(err("Caminho inválido"))?;
    let data = fs::read(&path).map_err(err("Falha ao ler o arquivo"))?;
    let plain = crate::crypto::decrypt(&data, &password)?;
    if plain.len() < 16 || &plain[..16] != b"SQLite format 3\0" {
        return Err("O conteúdo decifrado não é um banco SQLite válido".into());
    }
    fs::write(data_dir(&app)?.join(RESTORE_FILE), plain).map_err(err("Falha ao preparar restauração"))?;
    Ok(true)
}

#[tauri::command]
pub fn schedule_restore_from_backup(app: AppHandle, name: String) -> CmdResult<()> {
    let source = resolve_inside(&sub_dir(&app, "backups")?, &name)?;
    stage_restore(&app, &source)
}

/* ───────────── Cópia dos arquivos (files/ e covers/) ─────────────
 *
 * O backup do banco (VACUUM INTO) não leva os arquivos importados. Como cada arquivo guardado
 * pelo app tem nome único e nunca é alterado depois de importado, a cópia pode ser incremental:
 * `backups/files-store/<pasta>/` recebe só os arquivos que ainda não tem. Uma restauração
 * devolve, a partir dele, os arquivos que estiverem faltando.
 */
const FILE_STORE: &str = "files-store";
const MIRRORED: [&str; 2] = ["files", "covers"];

/// Copia de `src` para `dst` os arquivos que faltam (ou que têm tamanho diferente).
/// Grava com nome temporário e renomeia no fim, para nunca deixar uma cópia pela metade.
pub fn mirror_dir(src: &Path, dst: &Path) -> std::io::Result<usize> {
    fs::create_dir_all(dst)?;
    let mut copied = 0;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let name = entry.file_name();
        if name.to_string_lossy().ends_with(".partial") {
            continue;
        }
        let target = dst.join(&name);
        let len = entry.metadata()?.len();
        if fs::metadata(&target).map(|m| m.len() == len).unwrap_or(false) {
            continue;
        }
        let tmp = dst.join(format!("{}.partial", name.to_string_lossy()));
        fs::copy(entry.path(), &tmp)?;
        fs::rename(&tmp, &target)?;
        copied += 1;
    }
    Ok(copied)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileBackupReport {
    copied: usize,
    total: usize,
}

/// Atualiza a cópia dos arquivos. Chamado depois de cada backup do banco.
#[tauri::command]
pub fn backup_files(app: AppHandle) -> CmdResult<FileBackupReport> {
    let store = sub_dir(&app, "backups")?.join(FILE_STORE);
    let mut copied = 0;
    let mut total = 0;
    for folder in MIRRORED {
        let dst = store.join(folder);
        copied += mirror_dir(&sub_dir(&app, folder)?, &dst).map_err(err("Falha ao copiar os arquivos para o backup"))?;
        total += fs::read_dir(&dst).map(|d| d.count()).unwrap_or(0);
    }
    Ok(FileBackupReport { copied, total })
}

/// Devolve para `files/` e `covers/` os arquivos que existem na cópia e faltam na pasta do app.
fn restore_missing_files(dir: &Path) -> std::io::Result<usize> {
    let store = dir.join("backups").join(FILE_STORE);
    let mut restored = 0;
    for folder in MIRRORED {
        let src = store.join(folder);
        if src.is_dir() {
            restored += mirror_dir(&src, &dir.join(folder))?;
        }
    }
    Ok(restored)
}

#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.restart();
}

/// Renomeia tentando por até 2 s: no Windows, o arquivo fica preso por um instante depois que uma
/// conexão fecha ou enquanto o processo anterior termina de sair num reinício.
fn rename_with_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut attempt = 0;
    loop {
        match fs::rename(from, to) {
            Err(_) if attempt < 20 => {
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            other => return other,
        }
    }
}

/// Move o banco atual para `safety` sem perder gravações. O banco roda em WAL, então as mais recentes
/// podem estar só no `-wal`: primeiro elas vão para o `.db` (checkpoint). Antes de tentar, o `-wal` é
/// copiado com o nome que o SQLite espera ao lado da cópia (`<cópia>-wal`), porque abrir um banco
/// danificado pode até apagá-lo; a cópia só é descartada se o checkpoint der certo. Ao final, não
/// sobra `-wal` antigo ao lado do `.db`, o que corromperia o banco restaurado.
fn preserve_current_db(db: &Path, safety: &Path) -> CmdResult<()> {
    let side = |suffix: &str| PathBuf::from(format!("{}{suffix}", db.display()));
    let (wal, shm) = (side("-wal"), side("-shm"));
    let safety_wal = PathBuf::from(format!("{}-wal", safety.display()));
    if wal.exists() {
        fs::copy(&wal, &safety_wal).map_err(err("Falha ao preservar o -wal do banco atual"))?;
    }
    let merged = tauri::async_runtime::block_on(crate::db::checkpoint_file(db));
    if let Err(e) = &merged {
        eprintln!("Checkpoint antes da restauração falhou; o -wal fica guardado com a cópia: {e}");
    }
    if let Err(e) = rename_with_retry(db, safety) {
        let _ = fs::remove_file(&safety_wal);
        return Err(format!("Falha ao preservar banco atual: {e}"));
    }
    if merged.is_ok() {
        let _ = fs::remove_file(&safety_wal);
    }
    for path in [wal, shm] {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

/// Executada na inicialização: se houver uma restauração agendada, o banco atual é
/// preservado em `backups/pre-restore-*.db` e substituído pelo arquivo escolhido.
pub fn apply_pending_restore(app: &AppHandle) -> CmdResult<()> {
    let dir = data_dir(app)?;
    let pending = dir.join(RESTORE_FILE);
    if !pending.exists() {
        return Ok(());
    }
    let db = dir.join(DB_FILE);
    if db.exists() {
        let safety = sub_dir(app, "backups")?.join(format!("pre-restore-{}.db", now_millis()));
        preserve_current_db(&db, &safety)?;
    }
    fs::rename(&pending, &db).map_err(err("Falha ao restaurar banco"))?;
    // O banco restaurado pode citar arquivos que já tinham sido apagados da pasta do app.
    if let Err(e) = restore_missing_files(&dir) {
        eprintln!("Banco restaurado, mas alguns arquivos não puderam ser devolvidos: {e}");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_windows_names() {
        assert_eq!(sanitize_file_name("a/b:c*?.md"), "a-b-c--.md");
        assert_eq!(sanitize_file_name("   "), "sem-titulo");
        assert_eq!(sanitize_file_name("nome."), "nome");
    }

    #[test]
    fn mirrors_only_missing_files_and_restores_them() {
        let root = std::env::temp_dir().join(format!("psyche-mirror-{}", now_millis()));
        let files = root.join("files");
        fs::create_dir_all(&files).unwrap();
        fs::write(files.join("1-a.pdf"), b"aaa").unwrap();
        fs::write(files.join("2-b.txt"), b"bb").unwrap();
        let store = root.join("backups").join(FILE_STORE).join("files");
        assert_eq!(mirror_dir(&files, &store).unwrap(), 2);
        assert_eq!(mirror_dir(&files, &store).unwrap(), 0, "segunda vez: nada novo");
        fs::write(files.join("3-c.png"), b"c").unwrap();
        assert_eq!(mirror_dir(&files, &store).unwrap(), 1);
        // Usuário apaga um arquivo; a restauração o devolve.
        fs::remove_file(files.join("1-a.pdf")).unwrap();
        assert_eq!(restore_missing_files(&root).unwrap(), 1);
        assert_eq!(fs::read(files.join("1-a.pdf")).unwrap(), b"aaa");
        assert!(!store.join("1-a.pdf.partial").exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn calendar_months_are_right() {
        assert_eq!(year_month(0), (1970, 1));
        assert_eq!(year_month(20_760), (2026, 11)); // 2026-11-03
        assert_eq!(year_month(19_782), (2024, 2)); // 2024-02-29
    }

    #[test]
    fn retention_keeps_7_daily_4_weekly_12_monthly() {
        const DAY: u128 = 86_400_000;
        let today = 20_760u128 * DAY; // 2026-11-03
        // Um backup por dia durante 400 dias.
        let times: Vec<u128> = (0..400).map(|d| today - d * DAY).collect();
        let keep = retention_keep(&times, 7, 4, 12);
        // 7 diários + no máximo 4 semanais + 12 mensais (com sobreposição).
        assert!(keep.len() <= 7 + 4 + 12 && keep.len() >= 12, "{}", keep.len());
        for d in 0..7 {
            assert!(keep.contains(&d), "dia {d}");
        }
        // O backup mais antigo mantido tem cerca de 11 meses (o 12º mês para trás).
        let oldest = keep.iter().copied().max().unwrap();
        assert!((300..=370).contains(&oldest), "mais antigo: {oldest} dias");
        // Poucos backups: nada é apagado.
        assert_eq!(retention_keep(&times[..5], 7, 4, 12).len(), 5);
    }

    #[test]
    fn recognizes_real_pdfs_only() {
        assert!(is_pdf_header(b"%PDF-1.7\n%..."));
        assert!(is_pdf_header(b"\xEF\xBB\xBF%PDF-1.4"));
        assert!(is_pdf_header(b" \r\n%PDF-1.4"));
        assert!(!is_pdf_header(b"<html><script>alert(1)</script>"));
        assert!(!is_pdf_header(b"<html><!-- %PDF-1.7 --><script>alert(1)</script>"));
        assert!(!is_pdf_header(b""));
    }

    /// Pasta com um banco em WAL no estado de uma queda: a última gravação só existe no `-wal`.
    fn wal_db_with_unmerged_row() -> (PathBuf, PathBuf) {
        use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode};
        use sqlx::{ConnectOptions, Connection};
        let root = std::env::temp_dir().join(format!("psyche-wal-{}-{:?}", now_millis(), std::thread::current().id()));
        fs::create_dir_all(root.join("live")).unwrap();
        let live = root.join("live").join(DB_FILE);
        let db = root.join(DB_FILE);
        tauri::async_runtime::block_on(async {
            let mut conn = SqliteConnectOptions::new().filename(&live).create_if_missing(true).journal_mode(SqliteJournalMode::Wal).connect().await.unwrap();
            sqlx::query("CREATE TABLE t (v TEXT)").execute(&mut conn).await.unwrap();
            sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)").fetch_one(&mut conn).await.unwrap();
            sqlx::query("INSERT INTO t VALUES ('ultima gravacao')").execute(&mut conn).await.unwrap();
            // Copiado com a conexão aberta: é o que uma queda ou um reinício deixa no disco.
            fs::copy(&live, &db).unwrap();
            fs::copy(format!("{}-wal", live.display()), format!("{}-wal", db.display())).unwrap();
            conn.close().await.unwrap();
        });
        (root, db)
    }

    fn rows_in(path: &Path) -> i64 {
        use sqlx::sqlite::SqliteConnectOptions;
        use sqlx::{ConnectOptions, Connection};
        tauri::async_runtime::block_on(async {
            let mut conn = SqliteConnectOptions::new().filename(path).connect().await.unwrap();
            let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM t").fetch_one(&mut conn).await.unwrap();
            conn.close().await.unwrap();
            n
        })
    }

    #[test]
    fn pre_restore_copy_keeps_writes_that_were_only_in_the_wal() {
        let (root, db) = wal_db_with_unmerged_row();
        // Prova de que o cenário é real: sem o -wal, o .db sozinho não tem a linha.
        let only_db = root.join("so-o-db.db");
        fs::copy(&db, &only_db).unwrap();
        assert_eq!(rows_in(&only_db), 0);

        let safety = root.join("pre-restore.db");
        preserve_current_db(&db, &safety).unwrap();
        assert!(!db.exists());
        assert!(!PathBuf::from(format!("{}-wal", db.display())).exists(), "-wal antigo corromperia o banco restaurado");
        assert!(!PathBuf::from(format!("{}-wal", safety.display())).exists(), "o checkpoint já levou tudo para o .db");
        // Copia só o arquivo .db: é o que uma restauração posterior usaria.
        let copy = root.join("copia.db");
        fs::copy(&safety, &copy).unwrap();
        assert_eq!(rows_in(&copy), 1);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn pre_restore_keeps_the_wal_when_the_checkpoint_fails() {
        let root = std::env::temp_dir().join(format!("psyche-wal-bad-{}", now_millis()));
        fs::create_dir_all(&root).unwrap();
        let db = root.join(DB_FILE);
        fs::write(&db, b"isto nao e um banco sqlite, mas ainda assim se preserva").unwrap();
        fs::write(format!("{}-wal", db.display()), b"conteudo do wal").unwrap();
        fs::write(format!("{}-shm", db.display()), b"indice").unwrap();
        let safety = root.join("pre-restore.db");
        preserve_current_db(&db, &safety).unwrap();
        assert!(safety.exists());
        assert_eq!(fs::read(format!("{}-wal", safety.display())).unwrap(), b"conteudo do wal");
        assert!(!db.exists());
        assert!(!PathBuf::from(format!("{}-wal", db.display())).exists());
        assert!(!PathBuf::from(format!("{}-shm", db.display())).exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_paths_outside_base() {
        let base = std::env::temp_dir().join(format!("psyche-base-{}", now_millis()));
        fs::create_dir_all(base.join("sub")).unwrap();
        fs::write(base.join("ok.txt"), b"x").unwrap();
        assert!(resolve_inside(&base, "ok.txt").is_ok());
        for bad in [
            "../x",
            "sub/../../x",
            "./ok.txt",
            "",
            "/etc/passwd",
            "C:\\Windows\\win.ini",
            "\\\\server\\share\\x",
        ] {
            assert!(resolve_inside(&base, bad).is_err(), "deveria recusar {bad:?}");
        }
        // No Windows, "..\\" e caminhos com unidade são componentes especiais (ParentDir/Prefix).
        #[cfg(windows)]
        for bad in ["..\\x", "sub\\..\\..\\x", "C:x", "\\\\?\\C:\\x"] {
            assert!(resolve_inside(&base, bad).is_err(), "deveria recusar {bad:?}");
        }
        // Um link simbólico dentro da pasta que aponta para fora também é recusado (canonicalize).
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/etc", base.join("fora")).unwrap();
            assert!(resolve_inside(&base, "fora/hostname").is_err());
        }
        let _ = fs::remove_dir_all(base);
    }
}
