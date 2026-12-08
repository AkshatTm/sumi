use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};

use rusqlite::backup::Backup;
use rusqlite::Connection;

use crate::db::time::{format_utc_date, now_unix_ms, parse_utc_date_start_ms, MS_PER_DAY};
use crate::db::{sidecar_path, verify_backup_file, AppState, Database};
use crate::error::BackendError;
use crate::recognition::{self, RecognitionOutcome};

const RECOGNITION_BATCH_SIZE: usize = 32;
const RECOGNITION_DEBOUNCE: Duration = Duration::from_millis(1500);

static RECOGNITION_SCHEDULED: AtomicBool = AtomicBool::new(false);
static RECOGNITION_PASS_LOCK: Mutex<()> = Mutex::new(());

const MAX_BACKUPS: usize = 14;
const BACKUP_INTERVAL_SECS: u64 = 86_400;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackupEntry {
    pub path: PathBuf,
    pub date: String,
    pub timestamp_ms: i64,
}

pub fn backups_dir_for(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("backups")
}

fn parse_backup_filename(name: &str) -> Option<String> {
    let date_part = name.strip_prefix("sumi-")?.strip_suffix(".db")?;
    if date_part.len() != 10 {
        return None;
    }
    parse_utc_date_start_ms(date_part)?;
    Some(date_part.to_owned())
}

fn modified_ms(path: &Path, date: &str) -> i64 {
    if let Ok(meta) = std::fs::metadata(path) {
        if let Ok(modified) = meta.modified() {
            if let Ok(dur) = modified.duration_since(UNIX_EPOCH) {
                if let Ok(ms) = i64::try_from(dur.as_millis()) {
                    return ms;
                }
            }
        }
    }
    parse_utc_date_start_ms(date).unwrap_or(0)
}

pub fn list_backups(db_path: &Path) -> Result<Vec<BackupEntry>, BackendError> {
    let dir = backups_dir_for(db_path);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        let Some(date) = parse_backup_filename(name) else {
            continue;
        };
        let timestamp_ms = modified_ms(&path, &date);
        entries.push(BackupEntry {
            path,
            date,
            timestamp_ms,
        });
    }
    entries.sort_by(|a, b| a.date.cmp(&b.date));
    Ok(entries)
}

pub fn run_backup(conn: &Connection, db_path: &Path, now_ms: i64) -> Result<PathBuf, BackendError> {
    let dir = backups_dir_for(db_path);
    std::fs::create_dir_all(&dir)?;
    let date = format_utc_date(now_ms);
    let final_path = dir.join(format!("sumi-{date}.db"));
    let tmp_path = dir.join(format!(
        ".sumi-{date}-{}-{}.db.tmp",
        std::process::id(),
        ulid::Ulid::new()
    ));

    let write_result = (|| -> Result<(), BackendError> {
        {
            let mut dst = Connection::open(&tmp_path)?;
            let backup = Backup::new(conn, &mut dst)?;
            backup.run_to_completion(256, Duration::from_millis(5), None)?;
        }
        if final_path.exists() {
            std::fs::remove_file(&final_path)?;
        }
        std::fs::rename(&tmp_path, &final_path)?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = std::fs::remove_file(&tmp_path);
    }
    write_result?;

    let existing = list_backups(db_path)?;
    if existing.len() > MAX_BACKUPS {
        let to_remove = existing.len() - MAX_BACKUPS;
        for entry in &existing[..to_remove] {
            let _ = std::fs::remove_file(&entry.path);
        }
    }
    Ok(final_path)
}

pub fn backup_if_due(
    conn: &Connection,
    db_path: &Path,
    now_ms: i64,
) -> Result<Option<PathBuf>, BackendError> {
    let existing = list_backups(db_path)?;
    let Some(latest) = existing.last() else {
        return run_backup(conn, db_path, now_ms).map(Some);
    };
    let mtime_date = format_utc_date(latest.timestamp_ms);
    let is_due = if mtime_date == latest.date {
        now_ms.saturating_sub(latest.timestamp_ms) >= MS_PER_DAY
    } else {
        parse_utc_date_start_ms(&latest.date)
            .is_some_and(|date_ms| now_ms.saturating_sub(date_ms) >= MS_PER_DAY)
    };
    if is_due {
        run_backup(conn, db_path, now_ms).map(Some)
    } else {
        Ok(None)
    }
}

pub fn restore_latest_backup(db_path: &Path) -> Result<Database, BackendError> {
    let existing = list_backups(db_path)?;
    let Some(latest) = existing.last() else {
        return Err(BackendError::NoBackupAvailable);
    };
    verify_backup_file(&latest.path)?;

    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    for suffix in ["-wal", "-shm", "-journal"] {
        let sidecar = sidecar_path(db_path, suffix);
        if sidecar.exists() {
            std::fs::remove_file(&sidecar)?;
        }
    }
    if db_path.exists() {
        std::fs::remove_file(db_path)?;
    }
    std::fs::copy(&latest.path, db_path)?;
    Database::open(db_path)
}

pub fn run_startup_maintenance(state: &AppState) {
    let result = state.with_db(|db| {
        db.purge_trash(None)?;
        let path = db.path().to_path_buf();
        backup_if_due(db.conn(), &path, now_unix_ms())?;
        Ok(())
    });
    if let Err(err) = result {
        tracing::error!(error = %err, "startup maintenance job failed");
    }
}

fn recognize_pending_batch(
    state: &AppState,
    page_id: Option<&str>,
) -> Result<Option<u32>, BackendError> {
    let pending = state.with_db(|db| db.list_pending_ink_words(page_id, RECOGNITION_BATCH_SIZE))?;
    if pending.is_empty() {
        return Ok(None);
    }
    let mut updates = Vec::with_capacity(pending.len());
    for word in pending {
        let text = match recognition::recognize_blob(&word.strokes) {
            Ok(RecognitionOutcome::Recognized(text)) => text,
            Ok(RecognitionOutcome::Empty) | Err(_) => String::new(),
            Ok(RecognitionOutcome::Unavailable(_)) => return Ok(None),
        };
        updates.push((word.id, word.page_id, word.strokes, text));
    }
    let applied = state.with_db(|db| db.apply_recognized_ink_batch(&updates))?;
    Ok(Some(applied))
}

pub fn run_recognition_pass(state: &AppState, page_id: Option<&str>) -> u32 {
    let Ok(_guard) = RECOGNITION_PASS_LOCK.lock() else {
        return 0;
    };
    let mut total = 0u32;
    loop {
        match recognize_pending_batch(state, page_id) {
            Ok(Some(applied)) if applied > 0 => total += applied,
            Ok(_) => break,
            Err(err) => {
                tracing::error!(error = %err, "recognition job failed");
                break;
            }
        }
    }
    total
}

pub fn schedule_recognition(state: AppState) {
    if RECOGNITION_SCHEDULED.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(RECOGNITION_DEBOUNCE).await;
        RECOGNITION_SCHEDULED.store(false, Ordering::SeqCst);
        let _ = tauri::async_runtime::spawn_blocking(move || {
            run_recognition_pass(&state, None);
        })
        .await;
    });
}

pub fn start_background_jobs(state: AppState) {
    schedule_recognition(state.clone());
    tauri::async_runtime::spawn(async move {
        let startup_state = state.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            run_startup_maintenance(&startup_state);
        })
        .await;

        let mut interval = tokio::time::interval(Duration::from_secs(BACKUP_INTERVAL_SECS));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        interval.tick().await;

        loop {
            interval.tick().await;
            let tick_state = state.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || {
                let res = tick_state.with_db(|db| {
                    let path = db.path().to_path_buf();
                    backup_if_due(db.conn(), &path, now_unix_ms())?;
                    Ok(())
                });
                if let Err(err) = res {
                    tracing::error!(error = %err, "periodic backup job failed");
                }
            })
            .await;
        }
    });
}
