pub mod commands;
pub mod db;
pub mod error;
pub mod export;
pub mod jobs;
pub mod logging;
pub mod recognition;

use tauri::Manager;

fn apply_window_backdrop(app: &tauri::App) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    #[cfg(windows)]
    let mica_applied = window_vibrancy::apply_mica(&window, Some(true)).is_ok();
    #[cfg(not(windows))]
    let mica_applied = false;
    if !mica_applied {
        let _ = window.set_background_color(Some(tauri::window::Color(15, 16, 19, 255)));
    }
}

pub fn run() {
    let _log_guard = logging::init();
    if let Err(err) = tauri::Builder::default()
        .setup(|app| {
            let state = db::AppState::open_default();
            jobs::start_background_jobs(state.clone());
            app.manage(state);
            apply_window_backdrop(app);
            Ok(())
        })
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_info,
            commands::save_fixture_line,
            commands::list_tree,
            commands::create_notebook,
            commands::create_section,
            commands::create_page,
            commands::rename_node,
            commands::move_node,
            commands::delete_notebook,
            commands::delete_section,
            commands::set_notebook_rule_spacing,
            commands::trash_page,
            commands::restore_page,
            commands::purge_trash,
            commands::get_page,
            commands::save_page,
            commands::save_draft,
            commands::get_draft,
            commands::clear_draft,
            commands::checkpoint,
            commands::list_versions,
            commands::get_version_snapshot,
            commands::restore_version,
            commands::get_settings,
            commands::set_setting,
            commands::get_db_status,
            commands::run_backup_now,
            commands::restore_latest_backup,
            commands::choose_db_folder,
            commands::list_templates,
            commands::upsert_template,
            commands::delete_template,
            commands::search,
            commands::list_backlinks,
            commands::get_recognition_status,
            commands::trigger_recognition_now,
            commands::list_trash,
            commands::get_notebook_fonts,
            commands::set_notebook_fonts,
            commands::save_image,
            commands::get_image,
            commands::duplicate_page,
            commands::list_page_meta,
            commands::set_page_starred,
            commands::set_page_zoom,
            export::commands::export_page_markdown,
            export::commands::export_notebook_markdown,
            export::commands::export_page_html,
            export::commands::export_page_pdf,
            export::commands::export_notebook_pdf,
        ])
        .run(tauri::generate_context!())
    {
        tracing::error!(error = %err, "failed to run Sumi application");
    }
}

#[cfg(test)]
mod tests {
    use ink_core::{FixtureLine, SizeLevel};

    use crate::commands::{get_runtime_info, sanitize_fixture_id, write_fixture_line};

    #[test]
    fn sanitize_fixture_id_rejects_traversal_and_invalid_chars() {
        for invalid in ["../x", "a/b", "", "a\\b", "..", "line.01", "a b", "x\0y"] {
            assert!(
                sanitize_fixture_id(invalid).is_err(),
                "expected rejection for {invalid:?}"
            );
        }
    }

    #[test]
    fn sanitize_fixture_id_accepts_valid_identifiers() {
        for valid in ["line-01", "sample_1", "ABC123", "a", "0-9_z"] {
            assert_eq!(sanitize_fixture_id(valid).unwrap(), valid);
        }
    }

    #[test]
    fn runtime_info_reports_sumi() {
        let info = get_runtime_info();
        assert_eq!(info.app_name, "Sumi");
        assert!(!info.version.is_empty());
        assert_eq!(info.debug, cfg!(debug_assertions));
    }

    #[test]
    fn write_fixture_line_creates_pretty_json_file() {
        let temp_root =
            std::env::temp_dir().join(format!("sumi-fixture-test-{}", std::process::id()));
        let fixture = FixtureLine {
            id: "line-01".to_owned(),
            text: "hello".to_owned(),
            level: SizeLevel::Body,
            strokes: vec![vec![[1.0, 2.0, 0.0], [3.0, 4.0, 10.0]]],
        };

        let saved_path = write_fixture_line(&fixture, &temp_root).unwrap();
        assert_eq!(saved_path, temp_root.join("line-01.json"));
        let content = std::fs::read_to_string(&saved_path).unwrap();
        let decoded: FixtureLine = serde_json::from_str(&content).unwrap();
        assert_eq!(decoded, fixture);

        let _ = std::fs::remove_dir_all(&temp_root);
    }
}
