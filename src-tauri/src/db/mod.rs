pub mod fonts;
pub mod images;
pub mod models;
pub mod pages_extra;
pub mod repo;
pub mod time;
pub mod trash;

use std::ffi::{OsStr, OsString};
use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::backup::Backup;
use rusqlite::{Connection, OpenFlags};
use rusqlite_migration::{Migrations, M};
use tokio::sync::Notify;

use crate::db::models::DbStatus;
use crate::db::time::now_unix_ms;
use crate::error::BackendError;
use crate::jobs;

pub struct Database {
    conn: Connection,
    path: PathBuf,
}

pub struct DbSlot {
    pub db: Option<Database>,
    pub db_path: PathBuf,
    pub config_file: Option<PathBuf>,
}

#[derive(Clone)]
pub struct AppState {
    inner: Arc<Mutex<DbSlot>>,
    recognition_notify: Arc<Notify>,
}

fn migrations() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(include_str!("../../migrations/001_initial.sql")),
        M::up(include_str!("../../migrations/002_notebook_fonts.sql")),
        M::up(include_str!(
            "../../migrations/003_images_and_page_meta.sql"
        )),
    ])
}

pub fn configure_connection(conn: &Connection) -> Result<(), BackendError> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    Ok(())
}

pub fn verify_quick_check(conn: &Connection) -> Result<(), BackendError> {
    let mut stmt = conn.prepare("PRAGMA quick_check")?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<String>, _>>()?;
    if rows.len() == 1 && rows[0].eq_ignore_ascii_case("ok") {
        Ok(())
    } else {
        Err(BackendError::IntegrityCheckFailed(rows.join("; ")))
    }
}

pub fn verify_backup_file(path: &Path) -> Result<(), BackendError> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags)?;
    verify_quick_check(&conn)
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, BackendError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let mut conn = Connection::open(path)?;
        configure_connection(&conn)?;
        verify_quick_check(&conn)?;
        migrations().to_latest(&mut conn)?;
        verify_quick_check(&conn)?;
        Ok(Self {
            conn,
            path: path.to_path_buf(),
        })
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn check_integrity(&self) -> bool {
        verify_quick_check(&self.conn).is_ok()
    }

    pub fn clone_via_backup_to(&self, target_path: &Path) -> Result<(), BackendError> {
        if let Some(parent) = target_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let tmp_name = format!(
            ".sumi-migrate-{}.db.tmp",
            ulid::Ulid::new().to_string().to_lowercase()
        );
        let tmp_path = target_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(tmp_name);
        let copy_result = (|| -> Result<(), BackendError> {
            {
                let mut dst = Connection::open(&tmp_path)?;
                let backup = Backup::new(&self.conn, &mut dst)?;
                backup.run_to_completion(256, Duration::from_millis(5), None)?;
            }
            if target_path.exists() {
                std::fs::remove_file(target_path)?;
            }
            std::fs::rename(&tmp_path, target_path)?;
            Ok(())
        })();
        if copy_result.is_err() {
            let _ = std::fs::remove_file(&tmp_path);
        }
        copy_result
    }
}

pub fn app_data_sumi_dir() -> Option<PathBuf> {
    let app_data = std::env::var_os("APPDATA")?;
    if app_data.is_empty() {
        return None;
    }
    Some(PathBuf::from(app_data).join("Sumi"))
}

pub fn db_path_config_file() -> Option<PathBuf> {
    Some(app_data_sumi_dir()?.join("db_path.txt"))
}

pub fn is_dir_writable(dir: &Path) -> bool {
    if std::fs::create_dir_all(dir).is_err() || !dir.is_dir() {
        return false;
    }
    let probe_name = format!(
        ".sumi-write-probe-{}-{}",
        std::process::id(),
        ulid::Ulid::new()
    );
    let probe_path = dir.join(probe_name);
    match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe_path)
    {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe_path);
            true
        }
        Err(_) => false,
    }
}

pub fn resolve_db_path_with(
    env_override: Option<&OsStr>,
    config_file: Option<&Path>,
    default_dir: &Path,
) -> PathBuf {
    if let Some(raw_env) = env_override {
        let text = raw_env.to_string_lossy();
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Some(cfg_path) = config_file {
        if let Ok(content) = std::fs::read_to_string(cfg_path) {
            let trimmed = content.trim();
            if !trimmed.is_empty() {
                let configured = PathBuf::from(trimmed);
                if configured.is_dir() {
                    return configured.join("sumi.db");
                }
                return configured;
            }
        }
    }
    if is_dir_writable(default_dir) {
        return default_dir.join("sumi.db");
    }
    if let Some(cfg_dir) = config_file.and_then(Path::parent) {
        return cfg_dir.join("sumi.db");
    }
    PathBuf::from("sumi.db")
}

pub fn resolve_db_path() -> PathBuf {
    let env_override = std::env::var_os("SUMI_DB_PATH");
    let config_file = db_path_config_file();
    resolve_db_path_with(
        env_override.as_deref(),
        config_file.as_deref(),
        Path::new("C:\\LocalNotes"),
    )
}

pub fn persist_db_path(config_file: &Path, db_path: &Path) -> Result<(), BackendError> {
    if let Some(parent) = config_file.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    std::fs::write(config_file, format!("{}\n", db_path.display()))?;
    Ok(())
}

pub fn sidecar_path(db_path: &Path, suffix: &str) -> PathBuf {
    let mut os = OsString::from(db_path.as_os_str());
    os.push(suffix);
    PathBuf::from(os)
}

fn paths_match(left: &Path, right: &Path) -> bool {
    if left == right {
        return true;
    }
    match (std::fs::canonicalize(left), std::fs::canonicalize(right)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

impl AppState {
    pub fn open_default() -> Self {
        let db_path = resolve_db_path();
        let config_file = db_path_config_file();
        let db = match Database::open(&db_path) {
            Ok(db) => Some(db),
            Err(err) => {
                tracing::error!(
                    error = %err,
                    path = %db_path.display(),
                    "failed to open database on startup"
                );
                None
            }
        };
        Self {
            inner: Arc::new(Mutex::new(DbSlot {
                db,
                db_path,
                config_file,
            })),
            recognition_notify: Arc::new(Notify::new()),
        }
    }

    pub fn open_at(db_path: PathBuf, config_file: Option<PathBuf>) -> Result<Self, BackendError> {
        let db = Database::open(&db_path)?;
        Ok(Self {
            inner: Arc::new(Mutex::new(DbSlot {
                db: Some(db),
                db_path,
                config_file,
            })),
            recognition_notify: Arc::new(Notify::new()),
        })
    }

    pub fn from_parts(
        db: Option<Database>,
        db_path: PathBuf,
        config_file: Option<PathBuf>,
    ) -> Self {
        Self {
            inner: Arc::new(Mutex::new(DbSlot {
                db,
                db_path,
                config_file,
            })),
            recognition_notify: Arc::new(Notify::new()),
        }
    }

    pub fn notify_recognition(&self) {
        self.recognition_notify.notify_one();
    }

    pub fn recognition_notifier(&self) -> Arc<Notify> {
        Arc::clone(&self.recognition_notify)
    }

    pub fn with_db<F, T>(&self, f: F) -> Result<T, BackendError>
    where
        F: FnOnce(&mut Database) -> Result<T, BackendError>,
    {
        let mut guard = self.inner.lock().map_err(|_| BackendError::StatePoisoned)?;
        let Some(db) = guard.db.as_mut() else {
            return Err(BackendError::DatabaseUnavailable(
                guard.db_path.to_string_lossy().into_owned(),
            ));
        };
        f(db)
    }

    pub fn get_db_status(&self) -> Result<DbStatus, BackendError> {
        let guard = self.inner.lock().map_err(|_| BackendError::StatePoisoned)?;
        let integrity_ok = guard.db.as_ref().is_some_and(Database::check_integrity);
        build_db_status(&guard.db_path, integrity_ok)
    }

    pub fn run_backup_now(&self) -> Result<DbStatus, BackendError> {
        let guard = self.inner.lock().map_err(|_| BackendError::StatePoisoned)?;
        let Some(db) = guard.db.as_ref() else {
            return Err(BackendError::DatabaseUnavailable(
                guard.db_path.to_string_lossy().into_owned(),
            ));
        };
        jobs::run_backup(db.conn(), &guard.db_path, now_unix_ms())?;
        let integrity_ok = db.check_integrity();
        build_db_status(&guard.db_path, integrity_ok)
    }

    pub fn restore_latest_backup(&self) -> Result<DbStatus, BackendError> {
        let mut guard = self.inner.lock().map_err(|_| BackendError::StatePoisoned)?;
        let db_path = guard.db_path.clone();
        let backups = jobs::list_backups(&db_path)?;
        let Some(latest) = backups.last() else {
            return Err(BackendError::NoBackupAvailable);
        };
        verify_backup_file(&latest.path)?;
        drop(guard.db.take());
        let restored = jobs::restore_latest_backup(&db_path)?;
        let integrity_ok = restored.check_integrity();
        guard.db = Some(restored);
        build_db_status(&db_path, integrity_ok)
    }

    pub fn choose_db_folder(&self, folder_path: String) -> Result<DbStatus, BackendError> {
        let trimmed = folder_path.trim();
        if trimmed.is_empty() {
            return Err(BackendError::InvalidInput(
                "folder path cannot be empty".to_owned(),
            ));
        }
        let target_dir = PathBuf::from(trimmed);
        if target_dir.exists() && !target_dir.is_dir() {
            return Err(BackendError::InvalidInput(
                "selected path is not a directory".to_owned(),
            ));
        }
        if !is_dir_writable(&target_dir) {
            return Err(BackendError::InvalidInput(format!(
                "folder is not writable: {}",
                target_dir.display()
            )));
        }
        let target_db_path = target_dir.join("sumi.db");
        let mut guard = self.inner.lock().map_err(|_| BackendError::StatePoisoned)?;
        if !paths_match(&target_db_path, &guard.db_path) {
            if !target_db_path.exists() {
                if let Some(current_db) = guard.db.as_ref() {
                    current_db.clone_via_backup_to(&target_db_path)?;
                }
            }
            let new_db = Database::open(&target_db_path)?;
            if let Some(cfg_file) = guard.config_file.as_deref() {
                persist_db_path(cfg_file, &target_db_path)?;
            }
            guard.db = Some(new_db);
            guard.db_path = target_db_path.clone();
        } else if let Some(cfg_file) = guard.config_file.as_deref() {
            persist_db_path(cfg_file, &guard.db_path)?;
        }
        let integrity_ok = guard.db.as_ref().is_some_and(Database::check_integrity);
        build_db_status(&guard.db_path, integrity_ok)
    }
}

pub fn build_db_status(db_path: &Path, integrity_ok: bool) -> Result<DbStatus, BackendError> {
    let backups = jobs::list_backups(db_path)?;
    let newest = backups.last();
    Ok(DbStatus {
        db_path: db_path.to_string_lossy().into_owned(),
        integrity_ok,
        last_backup_path: newest.map(|b| b.path.to_string_lossy().into_owned()),
        last_backup_at: newest.map(|b| b.timestamp_ms),
        backup_count: backups.len(),
    })
}
