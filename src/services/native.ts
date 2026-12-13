/**
 * Ponte tipada para os comandos Rust (src-tauri/src/commands.rs). Toda operação de
 * arquivo passa por aqui; a interface nunca recebe acesso direto ao sistema de arquivos.
 */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface DataDirInfo {
  dataDir: string;
  dbPath: string;
  filesDir: string;
  coversDir: string;
  backupsDir: string;
}

export interface ImportedFile {
  storedPath: string;
  originalName: string;
  extension: string;
  size: number;
}

export interface DocumentImport extends ImportedFile {
  sha256: string;
  modifiedMs: number | null;
}

export interface BackupInfo {
  name: string;
  size: number;
  modifiedMs: number;
}

let dirs: DataDirInfo | null = null;

export async function dataDirInfo(): Promise<DataDirInfo> {
  if (!dirs) dirs = await invoke<DataDirInfo>("data_dir_info");
  return dirs;
}

/** Diretórios já carregados (disponíveis depois da inicialização do app). */
export function knownDirs(): DataDirInfo | null {
  return dirs;
}

const join = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, "")}\\${name}`;

export const fileUrl = (storedPath: string): string | null => (dirs ? convertFileSrc(join(dirs.filesDir, storedPath)) : null);
export const coverFileUrl = (storedPath: string): string | null => (dirs ? convertFileSrc(join(dirs.coversDir, storedPath)) : null);

export const native = {
  /** Cotação do Bitcoin (centavos por 1 BTC). Usa a internet: só chamar a pedido do usuário. */
  btcQuote: () => invoke<{ cents: number; source: string }>("btc_quote"),
  openDataDir: () => invoke<void>("open_data_dir"),
  importAttachment: () => invoke<ImportedFile | null>("import_attachment"),
  importCover: () => invoke<string | null>("import_cover"),
  importFinanceFile: () => invoke<ImportedFile | null>("import_finance_file"),
  importDocuments: () => invoke<DocumentImport[]>("import_documents"),
  checkStoredFiles: (storedPaths: string[]) => invoke<{ storedPath: string; exists: boolean; size: number | null }[]>("check_stored_files", { storedPaths }),
  hashStoredFile: (storedPath: string) => invoke<string>("hash_stored_file", { storedPath }),
  readStoredFile: async (storedPath: string) => new Uint8Array(await invoke<ArrayBuffer>("read_stored_file", { storedPath })),
  openAttachment: (storedPath: string) => invoke<void>("open_attachment", { storedPath }),
  revealAttachment: (storedPath: string) => invoke<void>("reveal_attachment", { storedPath }),
  deleteAttachment: (storedPath: string) => invoke<void>("delete_attachment", { storedPath }),
  saveTextFile: (defaultName: string, content: string, filterName: string, extension: string) =>
    invoke<string | null>("save_text_file", { defaultName, content, filterName, extension }),
  exportMarkdown: (files: { folder: string; name: string; content: string }[]) =>
    invoke<string | null>("export_markdown", { files }),
  listBackups: () => invoke<BackupInfo[]>("list_backups"),
  /** Rotação dos automáticos: diários, semanais e mensais a manter. */
  pruneBackups: (daily: number, weekly: number, monthly: number) => invoke<number>("prune_backups", { daily, weekly, monthly }),
  /** Abre o backup só para leitura: quick_check e contagem das tabelas principais. */
  verifyBackup: (name: string) => invoke<{ ok: boolean; quickCheck: string; counts: Record<string, number> }>("verify_backup", { name }),
  /** Cópia incremental de files/ e covers/ para backups/files-store/. */
  /** O arquivo guardado começa com a assinatura de PDF (e não só tem a extensão)? */
  isStoredPdf: (storedPath: string) => invoke<boolean>("is_stored_pdf", { storedPath }),
  backupMirrorInfo: () => invoke<string | null>("backup_mirror_info"),
  chooseBackupMirror: () => invoke<string | null>("choose_backup_mirror"),
  clearBackupMirror: () => invoke<void>("clear_backup_mirror"),
  /** Copia o backup para o segundo local (se configurado). false = sem segundo local. */
  mirrorBackup: (name: string) => invoke<boolean>("mirror_backup", { name }),
  backupFiles: () => invoke<{ copied: number; total: number }>("backup_files"),
  saveBackupCopy: (name: string) => invoke<string | null>("save_backup_copy", { name }),
  scheduleRestoreFromFile: () => invoke<boolean>("schedule_restore_from_file"),
  /** A senha vai só para o Rust, na memória, durante a chamada; nunca é guardada. */
  saveEncryptedBackup: (name: string, password: string) => invoke<string | null>("save_encrypted_backup", { name, password }),
  scheduleRestoreFromEncrypted: (password: string) => invoke<boolean>("schedule_restore_from_encrypted", { password }),
  scheduleRestoreFromBackup: (name: string) => invoke<void>("schedule_restore_from_backup", { name }),
  restartApp: () => invoke<void>("restart_app"),
};

/** Abre um link externo no navegador padrão (apenas http, https e mailto). */
export async function openExternal(url: string): Promise<void> {
  if (!/^(https?:|mailto:)/i.test(url)) throw new Error("Somente links http(s) e mailto podem ser abertos.");
  await openUrl(url);
}
