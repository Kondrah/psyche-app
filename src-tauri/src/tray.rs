//! Bandeja do sistema e "fechar para a bandeja".
//!
//! Com a janela escondida (e não fechada), a interface continua rodando, então os lembretes de
//! prazos, da rotina de oração e do cronômetro de estudo continuam disparando. Para sair de
//! verdade, use "Sair" no menu da bandeja.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime, WindowEvent};

/// Preferência "fechar para a bandeja". Ligada por padrão; a interface envia o valor salvo.
pub struct CloseToTray(pub AtomicBool);

/// Argumento passado pela inicialização automática com o Windows.
pub const MINIMIZED_ARG: &str = "--minimized";

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir Psyché", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair (os lembretes param)", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &sep, &quit])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Psyché")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Intercepta o fechamento da janela principal: esconde em vez de encerrar, se a preferência
/// estiver ligada.
pub fn on_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        let keep = window.app_handle().state::<CloseToTray>().0.load(Ordering::Relaxed);
        if keep && window.label() == "main" {
            api.prevent_close();
            let _ = window.hide();
        }
    }
}

/// Tempo máximo que a interface tem para gravar o que está pendente antes do encerramento.
const QUIT_GRACE: std::time::Duration = std::time::Duration::from_secs(2);

/// "Sair": pede à interface que grave os salvamentos automáticos pendentes (evento `app-quit`) e
/// encerra quando ela confirmar (`confirm_quit`) ou, se ela não responder, depois de `QUIT_GRACE`.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    use tauri::Emitter;
    if app.emit("app-quit", ()).is_err() {
        app.exit(0);
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_GRACE);
        handle.exit(0);
    });
}

/// Chamado pela interface depois de gravar tudo o que estava pendente.
#[tauri::command]
pub fn confirm_quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub fn set_close_to_tray(state: tauri::State<'_, CloseToTray>, enabled: bool) {
    state.0.store(enabled, Ordering::Relaxed);
}

/// Se o app foi aberto pela inicialização automática, começa escondido na bandeja.
#[tauri::command]
pub fn started_minimized() -> bool {
    std::env::args().any(|a| a == MINIMIZED_ARG)
}

/// Atalho global de captura (funciona com o app na bandeja): traz a janela e abre a captura.
pub const CAPTURE_SHORTCUT: &str = "CmdOrCtrl+Shift+Space";

pub fn capture_shortcut_plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use tauri::Emitter;
    use tauri_plugin_global_shortcut::{Builder, ShortcutState};
    // O atalho NÃO é registrado aqui: o plugin aborta a inicialização do app se o registro falhar
    // (ex.: outro programa já usa a combinação). Ver `register_capture_shortcut`.
    Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                show_main(app);
                let _ = app.emit("capture", ());
            }
        })
        .build()
}

/// Registra o atalho global; se outro programa já o usa, o app abre normalmente sem ele (dentro
/// da janela, Ctrl+Shift+Espaço continua funcionando pela interface).
pub fn register_capture_shortcut<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    if let Err(e) = app.global_shortcut().register(CAPTURE_SHORTCUT) {
        eprintln!("Atalho global de captura indisponível ({CAPTURE_SHORTCUT}): {e}");
    }
}
