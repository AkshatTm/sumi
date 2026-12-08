use std::path::PathBuf;

use rusqlite::{params, Connection};
use sumi_lib::db::Database;
use sumi_lib::error::BackendError;

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sumi-p7-fonts-{}-{}",
            std::process::id(),
            ulid::Ulid::new()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self { path: dir }
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

#[test]
fn fresh_notebook_has_default_fonts() {
    let temp = TempDirGuard::new();
    let db = Database::open(&temp.path.join("sumi.db")).unwrap();
    let nb = db.create_notebook("Physics".to_owned(), None).unwrap();
    let fonts = db.get_notebook_fonts(nb).unwrap();
    assert_eq!(fonts.font_family, "Inter");
    assert_eq!(fonts.code_font, "Cascadia Code");
}

#[test]
fn migration_gives_existing_rows_defaults() {
    let temp = TempDirGuard::new();
    let path = temp.path.join("old.db");
    {
        let conn = Connection::open(&path).unwrap();
        let initial = std::fs::read_to_string(
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("migrations/001_initial.sql"),
        )
        .unwrap();
        conn.execute_batch(&initial).unwrap();
        conn.execute(
            "INSERT INTO notebooks (id, name, sort_key, created_at, updated_at) VALUES (?1, 'Old', 'a0', 1, 1)",
            params!["nb-old"],
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
    }
    let db = Database::open(&path).unwrap();
    let fonts = db.get_notebook_fonts("nb-old".to_owned()).unwrap();
    assert_eq!(fonts.font_family, "Inter");
    assert_eq!(fonts.code_font, "Cascadia Code");
}

#[test]
fn set_then_get_round_trips() {
    let temp = TempDirGuard::new();
    let db = Database::open(&temp.path.join("sumi.db")).unwrap();
    let nb = db.create_notebook("Physics".to_owned(), None).unwrap();
    db.set_notebook_fonts(nb.clone(), "Lora".to_owned(), "JetBrains Mono".to_owned())
        .unwrap();
    let fonts = db.get_notebook_fonts(nb).unwrap();
    assert_eq!(fonts.font_family, "Lora");
    assert_eq!(fonts.code_font, "JetBrains Mono");
}

#[test]
fn unknown_fonts_are_rejected() {
    let temp = TempDirGuard::new();
    let db = Database::open(&temp.path.join("sumi.db")).unwrap();
    let nb = db.create_notebook("Physics".to_owned(), None).unwrap();
    let bad_page = db.set_notebook_fonts(
        nb.clone(),
        "Comic Sans".to_owned(),
        "Cascadia Code".to_owned(),
    );
    assert!(matches!(bad_page, Err(BackendError::InvalidInput(_))));
    let bad_code = db.set_notebook_fonts(nb.clone(), "Inter".to_owned(), "Fira Code".to_owned());
    assert!(matches!(bad_code, Err(BackendError::InvalidInput(_))));
    assert_eq!(db.get_notebook_fonts(nb).unwrap().font_family, "Inter");
}

#[test]
fn unknown_notebook_is_not_found() {
    let temp = TempDirGuard::new();
    let db = Database::open(&temp.path.join("sumi.db")).unwrap();
    assert!(matches!(
        db.get_notebook_fonts("missing".to_owned()),
        Err(BackendError::NotFound(_))
    ));
    assert!(matches!(
        db.set_notebook_fonts(
            "missing".to_owned(),
            "Inter".to_owned(),
            "Cascadia Code".to_owned()
        ),
        Err(BackendError::NotFound(_))
    ));
}
