use std::collections::HashMap;
use std::path::{Path, PathBuf};

use ink_core::FixtureLine;
use serde::Serialize;
use tauri::State;

use crate::db::models::{
    BacklinkSummary, DbStatus, NodeKind, PageData, PageVersionSnapshot, PageVersionSummary,
    RecognitionStatus, SavePagePayload, SearchHit, TemplateRecord, TreeResponse,
};
use crate::db::trash::TrashedPage;
use crate::db::AppState;
use crate::error::BackendError;
use crate::{jobs, recognition};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub app_name: String,
    pub version: String,
    pub debug: bool,
}

#[tauri::command]
pub fn get_runtime_info() -> RuntimeInfo {
    RuntimeInfo {
        app_name: "Sumi".to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        debug: cfg!(debug_assertions),
    }
}

pub fn sanitize_fixture_id(id: &str) -> Result<&str, BackendError> {
    let is_valid = !id.is_empty()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-');
    if is_valid {
        Ok(id)
    } else {
        Err(BackendError::InvalidFixtureId(id.to_owned()))
    }
}

pub fn workspace_fixtures_dir() -> Result<PathBuf, BackendError> {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let workspace_root = manifest_dir
        .parent()
        .ok_or(BackendError::WorkspaceRootNotFound)?;
    Ok(workspace_root
        .join("crates")
        .join("ink-core")
        .join("fixtures")
        .join("handwriting"))
}

pub fn write_fixture_line(fixture: &FixtureLine, dir: &Path) -> Result<PathBuf, BackendError> {
    let id = sanitize_fixture_id(&fixture.id)?;
    std::fs::create_dir_all(dir)?;
    let path = dir.join(format!("{id}.json"));
    let json = serde_json::to_string_pretty(fixture)?;
    std::fs::write(&path, format!("{json}\n"))?;
    Ok(path)
}

#[tauri::command]
pub fn save_fixture_line(fixture: FixtureLine) -> Result<String, String> {
    let dir = workspace_fixtures_dir().map_err(|err| err.to_string())?;
    let path = write_fixture_line(&fixture, &dir).map_err(|err| err.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

async fn run_blocking<F, T>(f: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, BackendError> + Send + 'static,
    T: Send + 'static,
{
    let result = tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|err| BackendError::TaskJoin(err.to_string()).to_string())?;
    result.map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_tree(state: State<'_, AppState>) -> Result<TreeResponse, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.list_tree())).await
}

#[tauri::command]
pub async fn create_notebook(
    state: State<'_, AppState>,
    name: String,
    sort_key: Option<String>,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.create_notebook(name, sort_key))).await
}

#[tauri::command]
pub async fn create_section(
    state: State<'_, AppState>,
    notebook_id: String,
    name: String,
    sort_key: Option<String>,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.create_section(notebook_id, name, sort_key)))
        .await
}

#[tauri::command]
pub async fn create_page(
    state: State<'_, AppState>,
    section_id: String,
    title: String,
    template: Option<String>,
    sort_key: Option<String>,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        app_state.with_db(|db| db.create_page(section_id, title, template, sort_key))
    })
    .await
}

#[tauri::command]
pub async fn rename_node(
    state: State<'_, AppState>,
    kind: NodeKind,
    id: String,
    name: String,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.rename_node(kind, id, name))).await
}

#[tauri::command]
pub async fn move_node(
    state: State<'_, AppState>,
    kind: NodeKind,
    id: String,
    new_parent_id: Option<String>,
    sort_key: String,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.move_node(kind, id, new_parent_id, sort_key)))
        .await
}

#[tauri::command]
pub async fn delete_notebook(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.delete_notebook(id))).await
}

#[tauri::command]
pub async fn delete_section(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.delete_section(id))).await
}

#[tauri::command]
pub async fn set_notebook_rule_spacing(
    state: State<'_, AppState>,
    id: String,
    rule_spacing: f64,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.set_notebook_rule_spacing(id, rule_spacing)))
        .await
}

#[tauri::command]
pub async fn trash_page(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.trash_page(id))).await
}

#[tauri::command]
pub async fn restore_page(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.restore_page(id))).await
}

#[tauri::command]
pub async fn purge_trash(state: State<'_, AppState>, id: Option<String>) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.purge_trash(id))).await
}

#[tauri::command]
pub async fn list_trash(state: State<'_, AppState>) -> Result<Vec<TrashedPage>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.list_trash())).await
}

#[tauri::command]
pub async fn get_page(state: State<'_, AppState>, id: String) -> Result<PageData, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.get_page(id))).await
}

#[tauri::command]
pub async fn save_page(
    state: State<'_, AppState>,
    payload: SavePagePayload,
) -> Result<i64, String> {
    let app_state = state.inner().clone();
    let recognition_state = app_state.clone();
    let revision = run_blocking(move || app_state.with_db(|db| db.save_page(payload))).await?;
    jobs::schedule_recognition(recognition_state);
    Ok(revision)
}

#[tauri::command]
pub async fn search(
    state: State<'_, AppState>,
    query: String,
    callout_kind: Option<String>,
) -> Result<Vec<SearchHit>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.search(&query, callout_kind.as_deref()))).await
}

#[tauri::command]
pub async fn list_backlinks(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Vec<BacklinkSummary>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.list_backlinks(&page_id))).await
}

#[tauri::command]
pub async fn get_recognition_status(
    state: State<'_, AppState>,
) -> Result<RecognitionStatus, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        let pending_count = app_state.with_db(|db| db.count_pending_ink_words())?;
        let (available, message) = recognition::check_recognition_availability();
        Ok(RecognitionStatus {
            available,
            pending_count,
            message,
        })
    })
    .await
}

#[tauri::command]
pub async fn trigger_recognition_now(
    state: State<'_, AppState>,
    page_id: Option<String>,
) -> Result<u32, String> {
    let app_state = state.inner().clone();
    run_blocking(move || Ok(jobs::run_recognition_pass(&app_state, page_id.as_deref()))).await
}

#[tauri::command]
pub async fn save_draft(
    state: State<'_, AppState>,
    page_id: String,
    strokes: Vec<u8>,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.save_draft(page_id, strokes))).await
}

#[tauri::command]
pub async fn get_draft(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Option<Vec<u8>>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.get_draft(page_id))).await
}

#[tauri::command]
pub async fn clear_draft(state: State<'_, AppState>, page_id: String) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.clear_draft(page_id))).await
}

#[tauri::command]
pub async fn checkpoint(
    state: State<'_, AppState>,
    page_id: String,
    label: Option<String>,
) -> Result<i64, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.checkpoint(page_id, label))).await
}

#[tauri::command]
pub async fn list_versions(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Vec<PageVersionSummary>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.list_versions(page_id))).await
}

#[tauri::command]
pub async fn get_version_snapshot(
    state: State<'_, AppState>,
    version_id: i64,
) -> Result<PageVersionSnapshot, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.get_version_snapshot(version_id))).await
}

#[tauri::command]
pub async fn restore_version(
    state: State<'_, AppState>,
    version_id: i64,
) -> Result<PageData, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.restore_version(version_id))).await
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<HashMap<String, String>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.get_settings())).await
}

#[tauri::command]
pub async fn set_setting(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.set_setting(key, value))).await
}

#[tauri::command]
pub async fn get_db_status(state: State<'_, AppState>) -> Result<DbStatus, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.get_db_status()).await
}

#[tauri::command]
pub async fn run_backup_now(state: State<'_, AppState>) -> Result<DbStatus, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.run_backup_now()).await
}

#[tauri::command]
pub async fn restore_latest_backup(state: State<'_, AppState>) -> Result<DbStatus, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.restore_latest_backup()).await
}

#[tauri::command]
pub async fn choose_db_folder(
    state: State<'_, AppState>,
    folder_path: String,
) -> Result<DbStatus, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.choose_db_folder(folder_path)).await
}

#[tauri::command]
pub async fn list_templates(state: State<'_, AppState>) -> Result<Vec<TemplateRecord>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.list_templates())).await
}

#[tauri::command]
pub async fn upsert_template(
    state: State<'_, AppState>,
    id: String,
    name: String,
    doc_json: String,
) -> Result<TemplateRecord, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.upsert_template(id, name, doc_json))).await
}

#[tauri::command]
pub async fn delete_template(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.delete_template(id))).await
}

#[tauri::command]
pub async fn get_notebook_fonts(
    state: State<'_, AppState>,
    notebook_id: String,
) -> Result<crate::db::fonts::NotebookFonts, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.get_notebook_fonts(notebook_id))).await
}

#[tauri::command]
pub async fn set_notebook_fonts(
    state: State<'_, AppState>,
    notebook_id: String,
    font_family: String,
    code_font: String,
) -> Result<crate::db::fonts::NotebookFonts, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        app_state.with_db(|db| db.set_notebook_fonts(notebook_id, font_family, code_font))
    })
    .await
}

#[tauri::command]
pub async fn save_image(
    state: State<'_, AppState>,
    page_id: String,
    mime: String,
    width: i64,
    height: i64,
    data_base64: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        let data = crate::db::images::base64_decode(&data_base64)?;
        app_state.with_db(|db| db.save_image(page_id, mime, width, height, data))
    })
    .await
}

#[tauri::command]
pub async fn get_image(
    state: State<'_, AppState>,
    id: String,
) -> Result<crate::db::images::ImagePayload, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.get_image(id))).await
}

#[tauri::command]
pub async fn duplicate_page(state: State<'_, AppState>, id: String) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.duplicate_page(id))).await
}

#[tauri::command]
pub async fn list_page_meta(
    state: State<'_, AppState>,
) -> Result<Vec<crate::db::pages_extra::PageMeta>, String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.list_page_meta())).await
}

#[tauri::command]
pub async fn set_page_starred(
    state: State<'_, AppState>,
    id: String,
    starred: bool,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.set_page_starred(id, starred))).await
}

#[tauri::command]
pub async fn set_page_zoom(
    state: State<'_, AppState>,
    id: String,
    zoom: f64,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    run_blocking(move || app_state.with_db(|db| db.set_page_zoom(id, zoom))).await
}
