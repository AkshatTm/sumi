pub mod commands;
pub mod error;
pub mod logging;

use tauri::Manager;

pub fn run() {
    let _log_guard = logging::init();
    if let Err(err) = tauri::Builder::default()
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
