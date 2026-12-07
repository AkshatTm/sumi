use std::path::PathBuf;

use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::EnvFilter;

fn resolve_log_dir() -> Option<PathBuf> {
    let app_data = std::env::var_os("APPDATA")?;
    if app_data.is_empty() {
        return None;
    }
    Some(PathBuf::from(app_data).join("Sumi").join("logs"))
}

fn build_file_appender() -> Option<(tracing_appender::non_blocking::NonBlocking, WorkerGuard)> {
    let log_dir = resolve_log_dir()?;
    if std::fs::create_dir_all(&log_dir).is_err() {
        return None;
    }
    let appender = RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("sumi")
        .filename_suffix("log")
        .build(&log_dir)
        .ok()?;
    Some(tracing_appender::non_blocking(appender))
}

fn default_env_filter() -> EnvFilter {
    EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"))
}

pub fn init() -> Option<WorkerGuard> {
    if let Some((writer, guard)) = build_file_appender() {
        if tracing_subscriber::fmt()
            .with_env_filter(default_env_filter())
            .with_ansi(false)
            .with_writer(writer)
            .try_init()
            .is_ok()
        {
            return Some(guard);
        }
        return None;
    }

    let _ = tracing_subscriber::fmt()
        .with_env_filter(default_env_filter())
        .with_writer(std::io::stderr)
        .try_init();
    None
}
