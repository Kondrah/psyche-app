mod commands;
mod crypto;
mod db;
mod quote;
mod tray;

use std::sync::atomic::AtomicBool;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        // Precisa ser o primeiro plugin: duas instâncias gravando no mesmo SQLite podem
        // corromper o banco. Uma segunda abertura apenas traz a janela existente à frente.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Também traz de volta uma janela escondida na bandeja.
            tray::show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![tray::MINIMIZED_ARG]),
        ))
        .plugin(tray::capture_shortcut_plugin())
        .manage(tray::CloseToTray(AtomicBool::new(true)))
        .on_window_event(tray::on_window_event)
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Uma restauração agendada precisa acontecer antes de o banco ser aberto
            // pela interface, por isso é feita aqui, na inicialização.
            if let Err(err) = commands::apply_pending_restore(app.handle()) {
                eprintln!("Falha ao aplicar restauração pendente: {err}");
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_title("Psyché");
                // A janela nasce invisível (tauri.conf.json) para não piscar quando o app é
                // aberto pela inicialização automática, que começa só na bandeja.
                if !tray::started_minimized() {
                    let _ = window.show();
                }
            }
            tray::setup(app.handle())?;
            tray::register_capture_shortcut(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::data_dir_info,
            commands::open_data_dir,
            commands::import_attachment,
            commands::import_cover,
            commands::import_finance_file,
            commands::read_stored_file,
            commands::import_documents,
            commands::check_stored_files,
            commands::hash_stored_file,
            commands::open_attachment,
            commands::reveal_attachment,
            commands::delete_attachment,
            commands::save_text_file,
            commands::export_markdown,
            commands::list_backups,
            commands::prune_backups,
            commands::save_backup_copy,
            commands::schedule_restore_from_file,
            commands::save_encrypted_backup,
            commands::schedule_restore_from_encrypted,
            commands::schedule_restore_from_backup,
            commands::restart_app,
            commands::backup_files,
            commands::is_stored_pdf,
            commands::backup_mirror_info,
            commands::choose_backup_mirror,
            commands::clear_backup_mirror,
            commands::mirror_backup,
            db::db_tx,
            db::verify_backup,
            quote::btc_quote,
            tray::set_close_to_tray,
            tray::started_minimized,
            tray::confirm_quit,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Psyché");
}
