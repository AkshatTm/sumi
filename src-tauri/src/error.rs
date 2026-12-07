use thiserror::Error;

#[derive(Debug, Error)]
pub enum BackendError {
    #[error("invalid fixture id: {0}")]
    InvalidFixtureId(String),
    #[error("workspace root directory not found")]
    WorkspaceRootNotFound,
    #[error("failed to serialize or deserialize json: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("migration error: {0}")]
    Migration(#[from] rusqlite_migration::Error),
    #[error("ink codec error: {0}")]
    Codec(#[from] ink_core::InkCoreError),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("stale revision for page {page_id}: expected {expected}, got {actual}")]
    StaleRevision {
        page_id: String,
        expected: i64,
        actual: i64,
    },
    #[error("database integrity check failed: {0}")]
    IntegrityCheckFailed(String),
    #[error("database unavailable: {0}")]
    DatabaseUnavailable(String),
    #[error("no backup available")]
    NoBackupAvailable,
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("internal state lock poisoned")]
    StatePoisoned,
    #[error("background task join failed: {0}")]
    TaskJoin(String),
}
