import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { getSetting, setSetting } from "../db/repositories/settings";

/**
 * Funcionamento em segundo plano: "fechar para a bandeja" (a janela some, os lembretes
 * continuam) e iniciar com o Windows (abre direto na bandeja).
 */
export const CLOSE_TO_TRAY_KEY = "app.closeToTray";

export async function applyCloseToTray(): Promise<void> {
  await invoke("set_close_to_tray", { enabled: await getSetting(CLOSE_TO_TRAY_KEY, true) });
}

export async function setCloseToTray(enabled: boolean): Promise<void> {
  await setSetting(CLOSE_TO_TRAY_KEY, enabled);
  await invoke("set_close_to_tray", { enabled });
}

export const autostartEnabled = (): Promise<boolean> => isEnabled();

export async function setAutostart(on: boolean): Promise<void> {
  if (on) await enable();
  else await disable();
}

/**
 * "Sair" pela bandeja: o Rust avisa (`app-quit`), a interface grava os salvamentos automáticos
 * pendentes e confirma. Se algo falhar, o Rust encerra sozinho depois de 2 s.
 */
export function listenForQuit(): void {
  void (async () => {
    const [{ listen }, { flushAll }] = await Promise.all([import("@tauri-apps/api/event"), import("../hooks/useAutosave")]);
    await listen("app-quit", async () => {
      await flushAll().catch((e) => console.error("Gravação antes de sair falhou:", e));
      await invoke("confirm_quit").catch(() => undefined);
    });
  })().catch((e) => console.error("Encerramento coordenado indisponível:", e));
}
