import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/eb-garamond";
import "@fontsource-variable/eb-garamond/wght-italic.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/components.css";
import "./styles/editor.css";
import "./styles/microcosm.css";
import "./styles/study.css";
import "./styles/prayer.css";
import "./styles/documents.css";
import "./styles/knowledge.css";
import "./styles/notes.css";
import { App } from "./App";
import { setDb } from "./db/client";
import { migrate, pendingMigrations } from "./db/migrate";
import { checkConnectionPragmas } from "./db/pragmas";
import { openTauriDb } from "./db/tauriDb";
import { backupBeforeMigration, startBackupSchedule } from "./services/backup";
import { listenForQuit } from "./services/background";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { BackupInfo, dataDirInfo, native } from "./services/native";
import { startReminderLoop } from "./services/reminders";
import { applyCloseToTray } from "./services/background";
import { errorMessage } from "./lib/util";

/**
 * Inicialização em ordem: abrir o banco → aplicar migrações → carregar caminhos →
 * backup automático (não bloqueante) → lembretes. Só então a interface é exibida, de
 * forma que nenhuma tela tenta ler dados antes de o esquema existir.
 */
class CorruptionError extends Error {}

let booting: Promise<void> | null = null;
// Memoizado: o StrictMode executa efeitos duas vezes em desenvolvimento.
const boot = () => (booting ??= start());

async function start(): Promise<void> {
  const db = await openTauriDb();
  setDb(db);
  // Nunca gravar sobre um banco danificado: detecta e orienta a restauração.
  const check = await db.select<{ quick_check: string }>("PRAGMA quick_check");
  if (check[0]?.quick_check !== "ok") throw new CorruptionError(check.map((r) => r.quick_check).join("; "));
  await dataDirInfo();
  // Banco existente com migrações pendentes: cópia de segurança antes de mexer no esquema.
  const { pending, current } = await pendingMigrations(db);
  if (pending.length && current > 0) await backupBeforeMigration(current, pending[pending.length - 1].version);
  await migrate(db);
  await checkConnectionPragmas(db);
  startBackupSchedule();
  startReminderLoop();
  listenForQuit();
  applyCloseToTray().catch((e) => console.error("Preferência da bandeja não aplicada:", e));
}

function Boot() {
  const [state, setState] = useState<"loading" | "ready" | { message: string; corrupt: boolean }>("loading");
  useEffect(() => {
    boot().then(
      () => setState("ready"),
      (e) => {
        console.error(e);
        setState({ message: errorMessage(e), corrupt: e instanceof CorruptionError });
      },
    );
  }, []);

  if (state === "ready")
    return (
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    );
  if (state === "loading") return <BootSplash />;
  return <Recovery message={state.message} corrupt={state.corrupt} />;
}

/** Enquanto o banco abre e as migrações rodam: a marca, discreta, no lugar de uma tela vazia. */
function BootSplash() {
  return (
    <div className="boot-splash" role="status" aria-live="polite">
      <span className="boot-mark" aria-hidden />
      <span className="sr-only">Abrindo o Psyché…</span>
    </div>
  );
}

/** Tela exibida quando o banco não abre ou falha na verificação de integridade. */
function Recovery({ message, corrupt }: { message: string; corrupt: boolean }) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    native.listBackups().then(setBackups, () => {});
  }, []);
  const restore = async (name?: string) => {
    try {
      if (name) await native.scheduleRestoreFromBackup(name);
      else if (!(await native.scheduleRestoreFromFile())) return;
      await native.restartApp();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  return (
    <div style={{ padding: 48, maxWidth: 760, overflowY: "auto", height: "100%" }}>
      <h1 style={{ fontSize: 26 }}>{corrupt ? "O banco de dados apresenta danos" : "Não foi possível iniciar o Psyché"}</h1>
      <div className="error-box">{message}</div>
      <p className="muted">
        {corrupt
          ? "Para proteger seu conteúdo, nada foi gravado. Restaure um backup abaixo: o banco atual é preservado em backups/pre-restore-*.db antes da troca."
          : "Seus dados não foram alterados. Tente reiniciar o app. Se o problema continuar, restaure um backup."}
      </p>
      {err && <div className="error-box">{err}</div>}
      <div className="toolbar" style={{ margin: "16px 0" }}>
        <button className="btn" onClick={() => location.reload()}>
          Tentar novamente
        </button>
        <button className="btn" onClick={() => restore()}>
          Restaurar de arquivo…
        </button>
        <button className="btn ghost" onClick={() => native.openDataDir()}>
          Abrir pasta de dados
        </button>
      </div>
      {backups.map((b) => (
        <div className="order-row" key={b.name}>
          <span className="grow mono" style={{ fontSize: 12.5 }}>
            {b.name}
          </span>
          <span className="faint" style={{ fontSize: 12 }}>
            {new Date(b.modifiedMs).toLocaleString("pt-BR")}
          </span>
          <button className="btn small" onClick={() => restore(b.name)}>
            Restaurar
          </button>
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Boot />
  </StrictMode>,
);
