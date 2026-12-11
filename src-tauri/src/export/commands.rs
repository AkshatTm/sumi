use tauri::{AppHandle, State};

use crate::db::AppState;
use crate::error::BackendError;
use crate::export;
use crate::export::pdf::print_html_to_pdf;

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

fn path_string(path: std::path::PathBuf) -> String {
    path.to_string_lossy().into_owned()
}

#[tauri::command]
pub async fn export_page_markdown(
    state: State<'_, AppState>,
    page_id: String,
    dest_dir: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        app_state
            .with_db(|db| export::export_page_markdown(db, &page_id, &dest_dir))
            .map(path_string)
    })
    .await
}

#[tauri::command]
pub async fn export_notebook_markdown(
    state: State<'_, AppState>,
    notebook_id: String,
    dest_dir: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        app_state
            .with_db(|db| export::export_notebook_markdown(db, &notebook_id, &dest_dir))
            .map(path_string)
    })
    .await
}

#[tauri::command]
pub async fn export_page_html(
    state: State<'_, AppState>,
    page_id: String,
    dest_dir: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        app_state
            .with_db(|db| export::export_page_html(db, &page_id, &dest_dir))
            .map(path_string)
    })
    .await
}

#[tauri::command]
pub async fn export_page_pdf(
    app: AppHandle,
    state: State<'_, AppState>,
    page_id: String,
    dest_dir: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        let (page, images, pdf_path) = app_state.with_db(|db| {
            let page = db.get_page(page_id.clone())?;
            let images = export::page_images(db, &page_id)?;
            let pdf_path = export::pdf_target_path(db, &page_id, &dest_dir)?;
            Ok((page, images, pdf_path))
        })?;
        let html = export::build_page_html_with_images(&page, &images)?;
        let html_path = std::env::temp_dir().join(format!(
            "sumi-export-{}.html",
            ulid::Ulid::new().to_string().to_lowercase()
        ));
        std::fs::write(&html_path, html)?;
        let printed = print_html_to_pdf(&app, &html_path, &pdf_path);
        let _ = std::fs::remove_file(&html_path);
        printed?;
        Ok(path_string(pdf_path))
    })
    .await
}

#[tauri::command]
pub async fn export_notebook_pdf(
    app: AppHandle,
    state: State<'_, AppState>,
    notebook_id: String,
    dest_dir: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    run_blocking(move || {
        let (html, pdf_path) = app_state.with_db(|db| {
            let pdf_path = export::notebook_pdf_target_path(db, &notebook_id, &dest_dir)?;
            let html = export::build_notebook_html(db, &notebook_id)?;
            Ok((html, pdf_path))
        })?;
        let html_path = std::env::temp_dir().join(format!(
            "sumi-export-{}.html",
            ulid::Ulid::new().to_string().to_lowercase()
        ));
        std::fs::write(&html_path, html)?;
        let printed = print_html_to_pdf(&app, &html_path, &pdf_path);
        let _ = std::fs::remove_file(&html_path);
        printed?;
        Ok(path_string(pdf_path))
    })
    .await
}
