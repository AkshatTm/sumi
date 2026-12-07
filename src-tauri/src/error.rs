use thiserror::Error;

#[derive(Debug, Error)]
pub enum BackendError {
    #[error("invalid fixture id: {0}")]
    InvalidFixtureId(String),
    #[error("workspace root directory not found")]
    WorkspaceRootNotFound,
    #[error("failed to serialize fixture: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}
