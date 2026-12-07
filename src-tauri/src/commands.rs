use std::path::{Path, PathBuf};

use ink_core::FixtureLine;
use serde::Serialize;

use crate::error::BackendError;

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
