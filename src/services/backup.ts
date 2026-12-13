import { getDb } from "../db/client";
import { getSetting, setSetting } from "../db/repositories/settings";
import { dataDirInfo, native } from "./native";

/** Retenção: 7 diários + 4 semanais + 12 mensais (os manuais e os de migração não entram). */
const RETENTION = [7, 4, 12] as const;
const DAY_MS = 86_400_000;

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

/**
 * Gera uma cópia consistente do banco com `VACUUM INTO`. Diferente de copiar o arquivo,
 * isso funciona com o banco aberto e produz um arquivo íntegro e compactado. Em seguida, os
 * arquivos importados (files/ e covers/) são copiados de forma incremental para
 * backups/files-store/, de onde uma restauração devolve os que estiverem faltando.
 */
export async function createBackup(kind: "auto" | "manual"): Promise<string> {
  const name = `${kind}-${stamp()}.db`;
  await vacuumInto(name);
  await native.backupFiles();
  if (kind === "auto") await native.pruneBackups(...RETENTION);
  await setSetting("backup.lastAt", Date.now());
  // Segundo local (pendrive, outro disco, nuvem): falha aqui não invalida o backup principal.
  await native
    .mirrorBackup(name)
    .then(() => setSetting("backup.mirrorError", null))
    .catch((e) => setSetting("backup.mirrorError", { at: Date.now(), message: String(e) }));
  // Teste de restauração: o backup acabado de criar abre, passa no quick_check e tem as mesmas
  // contagens do banco vivo. O resultado aparece em Configurações.
  await verifyAgainstLive(name).catch((e) => setSetting("backup.lastVerify", { at: Date.now(), name, ok: false, message: String(e) }));
  return name;
}

export interface VerifyResult {
  at: number;
  name: string;
  ok: boolean;
  message: string;
}

/**
 * Diferenças que indicam uma cópia incompleta. O banco continua em uso enquanto o backup é
 * verificado (o automático roda com o app aberto), então contagens um pouco diferentes são normais:
 * só conta como falha uma tabela vazia (ou ausente) na cópia que tem linhas no banco, ou uma cópia
 * com menos da metade das linhas.
 */
export function backupCountProblems(backup: Record<string, number>, live: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [table, n] of Object.entries(live)) {
    const b = backup[table];
    if (n <= 0) continue;
    if (b == null || b < 0) out.push(`${table}: ausente no backup`);
    else if (b === 0 || b < n / 2) out.push(`${table}: backup ${b}, banco ${n}`);
  }
  return out;
}

/** Compara as contagens do backup com as do banco aberto (ver `backupCountProblems`). */
export async function verifyAgainstLive(name: string): Promise<VerifyResult> {
  const check = await native.verifyBackup(name);
  const live: Record<string, number> = {};
  for (const table of Object.keys(check.counts)) {
    if (!/^[a-z_]+$/.test(table)) continue;
    const [r] = await getDb().select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
    live[table] = Number(r?.n ?? 0);
  }
  const diffs = backupCountProblems(check.counts, live);
  const ok = check.ok && diffs.length === 0;
  const result: VerifyResult = {
    at: Date.now(),
    name,
    ok,
    message: !check.ok ? `quick_check: ${check.quickCheck}` : diffs.length ? `contagens diferentes: ${diffs.join("; ")}` : "backup íntegro e completo",
  };
  await setSetting("backup.lastVerify", result);
  return result;
}

async function vacuumInto(name: string): Promise<void> {
  const { backupsDir } = await dataDirInfo();
  const path = `${backupsDir}\\${name}`.replaceAll("'", "''");
  await getDb().execute(`VACUUM INTO '${path}'`);
}

/**
 * Backup obrigatório antes de alterar o esquema de um banco que já tem dados. Se ele falhar, a
 * migração não acontece (o erro sobe para a tela de recuperação): migrar sem cópia é o risco
 * que este passo existe para evitar. Não conta como backup diário nem é apagado pela rotação.
 */
export async function backupBeforeMigration(fromVersion: number, toVersion: number): Promise<string> {
  const name = `pre-migration-v${fromVersion}-to-v${toVersion}-${stamp()}.db`;
  try {
    await vacuumInto(name);
    await native.backupFiles();
    await native.mirrorBackup(name).catch(() => false);
  } catch (e) {
    throw new Error(`O app precisa atualizar o banco (v${fromVersion} → v${toVersion}), mas não conseguiu fazer o backup de segurança antes. Nada foi alterado. Detalhe: ${e instanceof Error ? e.message : String(e)}`);
  }
  return name;
}

/** Já passou um dia desde o último backup (ou o relógio voltou para antes dele)? */
export const shouldBackup = (lastAt: number, now: number): boolean => now - lastAt >= DAY_MS || now < lastAt;

let running: Promise<string | null> | null = null;

/** Backup automático diário: na abertura e, com o app aberto (inclusive na bandeja), a cada verificação. */
export function runAutomaticBackup(): Promise<string | null> {
  running ??= (async () => {
    try {
      if (!(await getSetting("backup.auto", true))) return null;
      if (!shouldBackup(await getSetting<number>("backup.lastAt", 0), Date.now())) return null;
      return await createBackup("auto");
    } finally {
      running = null;
    }
  })();
  return running;
}

const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Com "fechar para a bandeja" e "Iniciar com o Windows", o app pode ficar semanas sem reiniciar.
 * Por isso o backup diário é conferido a cada hora e quando a janela volta a ficar visível
 * (inclusive depois de o computador sair da suspensão).
 */
export function startBackupSchedule(): () => void {
  const run = () => runAutomaticBackup().catch((e) => console.error("Backup automático falhou:", e));
  run();
  const handle = window.setInterval(run, CHECK_EVERY_MS);
  const onVisible = () => document.visibilityState === "visible" && run();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(handle);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
