use std::path::PathBuf;

use sumi_lib::db::time::MS_PER_DAY;
use sumi_lib::db::Database;

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sumi-p6-trash-{}-{}",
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

fn setup(temp: &TempDirGuard) -> (Database, String) {
    let db = Database::open(&temp.path.join("sumi.db")).unwrap();
    let nb = db.create_notebook("Physics".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "Optics".to_owned(), None).unwrap();
    (db, sec)
}

fn trash_at(db: &Database, page_id: &str, deleted_at: i64) {
    db.conn()
        .execute(
            "UPDATE pages SET deleted_at = ?1 WHERE id = ?2",
            rusqlite::params![deleted_at, page_id],
        )
        .unwrap();
}

#[test]
fn trashed_page_is_listed_with_days_left() {
    let temp = TempDirGuard::new();
    let (mut db, sec) = setup(&temp);
    let page = db
        .create_page(sec, "Lenses".to_owned(), None, None)
        .unwrap();
    let now = 100 * MS_PER_DAY;
    trash_at(&db, &page, now - 10 * MS_PER_DAY);

    let listed = db.list_trash_at(now).unwrap();

    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, page);
    assert_eq!(listed[0].title, "Lenses");
    assert_eq!(listed[0].notebook_name, "Physics");
    assert_eq!(listed[0].section_name, "Optics");
    assert_eq!(listed[0].deleted_at, now - 10 * MS_PER_DAY);
    assert_eq!(listed[0].days_left, 20);
}

#[test]
fn days_left_rounds_up_and_never_negative() {
    let temp = TempDirGuard::new();
    let (mut db, sec) = setup(&temp);
    let fresh = db
        .create_page(sec.clone(), "Fresh".to_owned(), None, None)
        .unwrap();
    let stale = db.create_page(sec, "Stale".to_owned(), None, None).unwrap();
    let now = 100 * MS_PER_DAY;
    trash_at(&db, &fresh, now - 1);
    trash_at(&db, &stale, now - 40 * MS_PER_DAY);

    let listed = db.list_trash_at(now).unwrap();
    let fresh_item = listed.iter().find(|p| p.id == fresh).unwrap();
    let stale_item = listed.iter().find(|p| p.id == stale).unwrap();

    assert_eq!(fresh_item.days_left, 30);
    assert_eq!(stale_item.days_left, 0);
}

#[test]
fn restored_page_leaves_trash() {
    let temp = TempDirGuard::new();
    let (mut db, sec) = setup(&temp);
    let page = db.create_page(sec, "Gone".to_owned(), None, None).unwrap();
    db.trash_page(page.clone()).unwrap();
    assert_eq!(db.list_trash().unwrap().len(), 1);

    db.restore_page(page).unwrap();

    assert!(db.list_trash().unwrap().is_empty());
}

#[test]
fn purged_page_leaves_trash() {
    let temp = TempDirGuard::new();
    let (mut db, sec) = setup(&temp);
    let single = db
        .create_page(sec.clone(), "One".to_owned(), None, None)
        .unwrap();
    let old = db.create_page(sec, "Old".to_owned(), None, None).unwrap();
    db.trash_page(single.clone()).unwrap();
    db.trash_page(old.clone()).unwrap();

    db.purge_trash(Some(single)).unwrap();
    let remaining = db.list_trash().unwrap();
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].id, old);

    trash_at(&db, &old, 0);
    db.purge_trash(None).unwrap();
    assert!(db.list_trash().unwrap().is_empty());
}
