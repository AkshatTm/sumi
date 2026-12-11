use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

use ink_core::codec::{compress_blob, encode_strokes};
use ink_core::{Point, Stroke};
use rusqlite::{params, TransactionBehavior};
use serde_json::Value;

use sumi_lib::db::models::{
    DbStatus, HeadingRecord, InkWordRecord, NodeKind, PageData, PageVersionSummary,
    SavePagePayload, SketchRecord, TemplateRecord, TreeResponse,
};
use sumi_lib::db::time::{format_utc_date, now_unix_ms, parse_utc_date_start_ms, MS_PER_DAY};
use sumi_lib::db::{resolve_db_path_with, AppState, Database};
use sumi_lib::error::BackendError;
use sumi_lib::jobs::{backup_if_due, list_backups, restore_latest_backup, run_backup};

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sumi-{prefix}-{}-{}",
            std::process::id(),
            ulid::Ulid::new()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self { path: dir }
    }

    fn db_path(&self) -> PathBuf {
        self.path.join("sumi.db")
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

fn sample_ink_bytes() -> Vec<u8> {
    encode_strokes(&[Stroke {
        points: vec![
            Point {
                x: 0.0,
                y: 0.0,
                t: 0.0,
            },
            Point {
                x: 12.5,
                y: 4.0,
                t: 8.0,
            },
        ],
    }])
}

fn assert_valid_tiptap_node(node: &Value) {
    let obj = node.as_object().unwrap();
    let node_type = obj.get("type").and_then(Value::as_str).unwrap();
    if node_type == "text" {
        let text = obj.get("text").and_then(Value::as_str).unwrap();
        assert!(!text.is_empty());
        return;
    }
    if node_type != "doc" {
        let attrs = obj.get("attrs").and_then(Value::as_object).unwrap();
        let id = attrs.get("id").and_then(Value::as_str).unwrap();
        assert!(!id.is_empty());
    }
    if let Some(children) = obj.get("content").and_then(Value::as_array) {
        for child in children {
            assert_valid_tiptap_node(child);
        }
    }
}

#[test]
fn schema_wal_foreign_keys_and_seeded_templates() {
    let temp = TempDirGuard::new("schema");
    let db = Database::open(&temp.db_path()).unwrap();

    let journal_mode: String = db
        .conn()
        .pragma_query_value(None, "journal_mode", |row| row.get(0))
        .unwrap();
    assert_eq!(journal_mode.to_lowercase(), "wal");

    let foreign_keys: i64 = db
        .conn()
        .pragma_query_value(None, "foreign_keys", |row| row.get(0))
        .unwrap();
    assert_eq!(foreign_keys, 1);

    let user_version: i64 = db
        .conn()
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert_eq!(user_version, 3);
    assert!(db.check_integrity());

    for table in [
        "notebooks",
        "sections",
        "pages",
        "ink_words",
        "sketches",
        "headings",
        "page_links",
        "page_versions",
        "drafts",
        "templates",
        "settings",
        "page_fts",
    ] {
        let count: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [table],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1, "missing table {table}");
    }

    for index in [
        "idx_sections_notebook",
        "idx_pages_section",
        "idx_ink_page",
        "idx_sketch_page",
        "idx_versions_page",
    ] {
        let count: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",
                [index],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1, "missing index {index}");
    }

    let mut stmt = db
        .conn()
        .prepare("SELECT id, doc_json FROM templates ORDER BY id ASC")
        .unwrap();
    let templates = stmt
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();

    let ids: Vec<&str> = templates.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(
        ids,
        vec!["algorithm", "blank", "rust-concept", "system-design"]
    );

    for (id, doc_json) in &templates {
        let parsed: Value = serde_json::from_str(doc_json).unwrap();
        assert_eq!(
            parsed.get("type").and_then(Value::as_str),
            Some("doc"),
            "{id}"
        );
        let content = parsed.get("content").and_then(Value::as_array).unwrap();
        assert!(!content.is_empty(), "template {id} has empty content");
        assert_valid_tiptap_node(&parsed);
    }
}

#[test]
fn time_helpers_format_and_parse_utc_dates() {
    assert_eq!(format_utc_date(0), "1970-01-01");
    assert_eq!(format_utc_date(-1), "1969-12-31");
    assert_eq!(format_utc_date(86_399_999), "1970-01-01");
    assert_eq!(format_utc_date(86_400_000), "1970-01-02");

    let leap_ms = parse_utc_date_start_ms("2024-02-29").unwrap();
    assert_eq!(format_utc_date(leap_ms), "2024-02-29");
    assert_eq!(format_utc_date(leap_ms + MS_PER_DAY), "2024-03-01");

    let dec_ms = parse_utc_date_start_ms("2026-12-08").unwrap();
    assert_eq!(format_utc_date(dec_ms), "2026-12-08");
    assert!(now_unix_ms() > 0);
}

#[test]
fn tree_crud_move_sort_key_and_rule_spacing() {
    let temp = TempDirGuard::new("tree-crud");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let nb1 = db.create_notebook("DSA".to_owned(), None).unwrap();
    let nb2 = db.create_notebook("Rust".to_owned(), None).unwrap();
    let sec1 = db
        .create_section(nb1.clone(), "Divide & Conquer".to_owned(), None)
        .unwrap();
    let sec2 = db
        .create_section(nb2.clone(), "Ownership".to_owned(), None)
        .unwrap();

    let p1 = db
        .create_page(
            sec1.clone(),
            "Quick Sort".to_owned(),
            Some("algorithm".to_owned()),
            None,
        )
        .unwrap();
    let p2 = db
        .create_page(sec1.clone(), "Blank Notes".to_owned(), None, None)
        .unwrap();

    let p1_data = db.get_page(p1.clone()).unwrap();
    assert_eq!(p1_data.template.as_deref(), Some("algorithm"));
    assert!(p1_data.doc_json.contains("Core invariant"));

    let p2_data = db.get_page(p2.clone()).unwrap();
    assert_eq!(p2_data.template, None);
    let p2_json: Value = serde_json::from_str(&p2_data.doc_json).unwrap();
    assert_valid_tiptap_node(&p2_json);

    let tree = db.list_tree().unwrap();
    assert_eq!(tree.notebooks.len(), 2);
    assert_eq!(tree.notebooks[0].id, nb1);
    assert_eq!(tree.notebooks[0].sort_key, "a0");
    assert_eq!(tree.notebooks[1].id, nb2);
    assert_eq!(tree.notebooks[1].sort_key, "a1");
    assert_eq!(tree.notebooks[0].rule_spacing, 28.0);
    assert_eq!(tree.notebooks[0].sections[0].pages.len(), 2);
    assert_eq!(tree.notebooks[0].sections[0].pages[0].sort_key, "a0");
    assert_eq!(tree.notebooks[0].sections[0].pages[1].sort_key, "a1");

    db.rename_node(NodeKind::Notebook, nb1.clone(), "Algorithms".to_owned())
        .unwrap();
    db.rename_node(NodeKind::Section, sec1.clone(), "Sorting".to_owned())
        .unwrap();
    db.rename_node(NodeKind::Page, p2.clone(), "Merge Sort".to_owned())
        .unwrap();

    db.move_node(NodeKind::Notebook, nb2.clone(), None, "Z9".to_owned())
        .unwrap();
    db.move_node(
        NodeKind::Page,
        p2.clone(),
        Some(sec2.clone()),
        "a0".to_owned(),
    )
    .unwrap();
    db.move_node(
        NodeKind::Section,
        sec1.clone(),
        Some(nb2.clone()),
        "a1".to_owned(),
    )
    .unwrap();

    db.set_notebook_rule_spacing(nb1.clone(), 34.0).unwrap();
    db.set_notebook_rule_spacing(nb2.clone(), 4.0).unwrap();
    assert!(matches!(
        db.set_notebook_rule_spacing(nb1.clone(), f64::NAN),
        Err(BackendError::InvalidInput(_))
    ));

    let moved_tree = db.list_tree().unwrap();
    assert_eq!(moved_tree.notebooks[0].id, nb2);
    assert_eq!(moved_tree.notebooks[0].rule_spacing, 16.0);
    assert_eq!(moved_tree.notebooks[0].sections.len(), 2);
    assert_eq!(moved_tree.notebooks[0].sections[0].id, sec2);
    assert_eq!(moved_tree.notebooks[0].sections[0].pages[0].id, p2);
    assert_eq!(
        moved_tree.notebooks[0].sections[0].pages[0].title,
        "Merge Sort"
    );
    assert_eq!(moved_tree.notebooks[0].sections[1].id, sec1);
    assert_eq!(moved_tree.notebooks[0].sections[1].name, "Sorting");
    assert_eq!(moved_tree.notebooks[1].id, nb1);
    assert_eq!(moved_tree.notebooks[1].name, "Algorithms");
    assert_eq!(moved_tree.notebooks[1].rule_spacing, 34.0);

    db.set_notebook_rule_spacing(nb1.clone(), 120.0).unwrap();
    let clamped_tree = db.list_tree().unwrap();
    assert_eq!(clamped_tree.notebooks[1].rule_spacing, 64.0);

    db.delete_section(sec2).unwrap();
    assert!(matches!(db.get_page(p2), Err(BackendError::NotFound(_))));

    db.delete_notebook(nb2).unwrap();
    assert!(matches!(db.get_page(p1), Err(BackendError::NotFound(_))));
}

#[test]
fn save_page_atomic_and_stale_revision_rejection() {
    let temp = TempDirGuard::new("save-page");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let nb = db.create_notebook("Notebook".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "Section".to_owned(), None).unwrap();
    let page_id = db
        .create_page(sec, "Initial".to_owned(), None, None)
        .unwrap();

    let ink1 = InkWordRecord {
        id: "ink-1".to_owned(),
        page_id: page_id.clone(),
        size_level: 1,
        color: 0,
        width: 42.0,
        height: 16.0,
        baseline: 12.0,
        strokes: sample_ink_bytes(),
        raw_strokes: sample_ink_bytes(),
        recognized_text: Some("pivot".to_owned()),
    };
    let sketch1 = SketchRecord {
        id: "sketch-1".to_owned(),
        page_id: page_id.clone(),
        anchor_block: "blk-1".to_owned(),
        height_lines: 4,
        strokes: sample_ink_bytes(),
    };
    let heading1 = HeadingRecord {
        block_id: "h-1".to_owned(),
        level: 3,
        text: Some("Partition".to_owned()),
        position: 0,
    };

    let rev1 = db
        .save_page(SavePagePayload {
            id: page_id.clone(),
            base_rev: 0,
            title: Some("Quick Sort".to_owned()),
            doc_json:
                r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"h-1","level":3}}]}"#
                    .to_owned(),
            ink_upserts: vec![ink1.clone()],
            ink_deletes: vec![],
            sketch_upserts: vec![sketch1.clone()],
            sketch_deletes: vec![],
            headings: vec![heading1],
        })
        .unwrap();
    assert_eq!(rev1, 1);

    let stale_err = db
        .save_page(SavePagePayload {
            id: page_id.clone(),
            base_rev: 0,
            title: Some("Should Fail".to_owned()),
            doc_json: r#"{"type":"doc","content":[]}"#.to_owned(),
            ink_upserts: vec![],
            ink_deletes: vec!["ink-1".to_owned()],
            sketch_upserts: vec![],
            sketch_deletes: vec!["sketch-1".to_owned()],
            headings: vec![],
        })
        .unwrap_err();
    assert!(matches!(
        stale_err,
        BackendError::StaleRevision {
            expected: 0,
            actual: 1,
            ..
        }
    ));

    let after_stale = db.get_page(page_id.clone()).unwrap();
    assert_eq!(after_stale.rev, 1);
    assert_eq!(after_stale.title, "Quick Sort");
    assert_eq!(after_stale.ink_words, vec![ink1]);
    assert_eq!(after_stale.sketches, vec![sketch1]);

    let ink2 = InkWordRecord {
        id: "ink-2".to_owned(),
        page_id: page_id.clone(),
        size_level: 2,
        color: 1,
        width: 55.0,
        height: 22.0,
        baseline: 16.0,
        strokes: sample_ink_bytes(),
        raw_strokes: sample_ink_bytes(),
        recognized_text: None,
    };

    let rev2 = db
        .save_page(SavePagePayload {
            id: page_id.clone(),
            base_rev: 1,
            title: None,
            doc_json:
                r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"h-2","level":2}}]}"#
                    .to_owned(),
            ink_upserts: vec![ink2.clone()],
            ink_deletes: vec!["ink-1".to_owned()],
            sketch_upserts: vec![],
            sketch_deletes: vec!["sketch-1".to_owned()],
            headings: vec![HeadingRecord {
                block_id: "h-2".to_owned(),
                level: 2,
                text: Some("Complexity".to_owned()),
                position: 10,
            }],
        })
        .unwrap();
    assert_eq!(rev2, 2);

    let updated = db.get_page(page_id.clone()).unwrap();
    assert_eq!(updated.title, "Quick Sort");
    assert_eq!(updated.rev, 2);
    assert_eq!(updated.ink_words, vec![ink2]);
    assert!(updated.sketches.is_empty());

    let heading_rows: Vec<(String, i64)> = {
        let mut stmt = db
            .conn()
            .prepare("SELECT block_id, level FROM headings WHERE page_id = ?1")
            .unwrap();
        stmt.query_map([&page_id], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap()
    };
    assert_eq!(heading_rows, vec![("h-2".to_owned(), 2)]);
}

#[test]
fn drafts_save_get_and_clear() {
    let temp = TempDirGuard::new("drafts");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let nb = db.create_notebook("NB".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "SEC".to_owned(), None).unwrap();
    let page_id = db.create_page(sec, "Page".to_owned(), None, None).unwrap();

    assert_eq!(db.get_draft(page_id.clone()).unwrap(), None);

    let draft_v1 = vec![1, 2, 3, 4, 5];
    db.save_draft(page_id.clone(), draft_v1.clone()).unwrap();
    assert_eq!(db.get_draft(page_id.clone()).unwrap(), Some(draft_v1));

    let draft_v2 = compress_blob(b"updated-stroke-draft");
    db.save_draft(page_id.clone(), draft_v2.clone()).unwrap();
    assert_eq!(db.get_draft(page_id.clone()).unwrap(), Some(draft_v2));

    db.clear_draft(page_id.clone()).unwrap();
    assert_eq!(db.get_draft(page_id).unwrap(), None);
}

#[test]
fn checkpoints_prune_unlabelled_beyond_50_and_restore_version() {
    let temp = TempDirGuard::new("checkpoints");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let nb = db.create_notebook("NB".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "SEC".to_owned(), None).unwrap();
    let page_id = db.create_page(sec, "Page".to_owned(), None, None).unwrap();

    let ink_v1 = InkWordRecord {
        id: "ink-v1".to_owned(),
        page_id: page_id.clone(),
        size_level: 1,
        color: 0,
        width: 30.0,
        height: 12.0,
        baseline: 9.0,
        strokes: sample_ink_bytes(),
        raw_strokes: sample_ink_bytes(),
        recognized_text: Some("v1".to_owned()),
    };
    let sketch_v1 = SketchRecord {
        id: "sk-v1".to_owned(),
        page_id: page_id.clone(),
        anchor_block: "blk-a".to_owned(),
        height_lines: 3,
        strokes: sample_ink_bytes(),
    };
    let doc_v1 = r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"blk-a","level":1},"content":[{"type":"text","text":"version 1"}]}]}"#.to_owned();

    db.save_page(SavePagePayload {
        id: page_id.clone(),
        base_rev: 0,
        title: None,
        doc_json: doc_v1.clone(),
        ink_upserts: vec![ink_v1.clone()],
        ink_deletes: vec![],
        sketch_upserts: vec![sketch_v1.clone()],
        sketch_deletes: vec![],
        headings: vec![],
    })
    .unwrap();

    let labelled_id = db
        .checkpoint(page_id.clone(), Some("before-refactor".to_owned()))
        .unwrap();

    db.save_page(SavePagePayload {
        id: page_id.clone(),
        base_rev: 1,
        title: None,
        doc_json: r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"blk-b","level":1},"content":[{"type":"text","text":"version 2"}]}]}"#.to_owned(),
        ink_upserts: vec![],
        ink_deletes: vec!["ink-v1".to_owned()],
        sketch_upserts: vec![],
        sketch_deletes: vec!["sk-v1".to_owned()],
        headings: vec![],
    })
    .unwrap();

    let mut unlabelled_ids = Vec::new();
    for _ in 0..55 {
        let vid = db.checkpoint(page_id.clone(), None).unwrap();
        unlabelled_ids.push(vid);
    }

    let versions = db.list_versions(page_id.clone()).unwrap();
    assert_eq!(versions.len(), 51);
    assert!(versions
        .iter()
        .any(|v| v.id == labelled_id && v.label.as_deref() == Some("before-refactor")));

    for pruned_id in &unlabelled_ids[..5] {
        assert!(!versions.iter().any(|v| v.id == *pruned_id));
    }
    for kept_id in &unlabelled_ids[5..] {
        assert!(versions.iter().any(|v| v.id == *kept_id));
    }

    let restored = db.restore_version(labelled_id).unwrap();
    assert_eq!(restored.rev, 3);
    assert_eq!(restored.doc_json, doc_v1);
    assert_eq!(restored.ink_words, vec![ink_v1]);
    assert_eq!(restored.sketches, vec![sketch_v1]);
}

#[test]
fn trash_restore_and_30_day_purge() {
    let temp = TempDirGuard::new("trash");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let nb = db.create_notebook("NB".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "SEC".to_owned(), None).unwrap();
    let p_old = db
        .create_page(sec.clone(), "Old".to_owned(), None, None)
        .unwrap();
    let p_recent = db
        .create_page(sec.clone(), "Recent".to_owned(), None, None)
        .unwrap();
    let p_active = db
        .create_page(sec, "Active".to_owned(), None, None)
        .unwrap();

    db.trash_page(p_old.clone()).unwrap();
    db.trash_page(p_recent.clone()).unwrap();

    db.restore_page(p_recent.clone()).unwrap();
    let tree_mid = db.list_tree().unwrap();
    assert_eq!(tree_mid.notebooks[0].sections[0].pages.len(), 2);
    assert_eq!(tree_mid.trash.len(), 1);
    assert_eq!(tree_mid.trash[0].id, p_old);

    db.trash_page(p_recent.clone()).unwrap();

    let now = now_unix_ms();
    db.conn()
        .execute(
            "UPDATE pages SET deleted_at = ?1 WHERE id = ?2",
            params![now - 31 * MS_PER_DAY, p_old],
        )
        .unwrap();
    db.conn()
        .execute(
            "UPDATE pages SET deleted_at = ?1 WHERE id = ?2",
            params![now - 5 * MS_PER_DAY, p_recent],
        )
        .unwrap();

    db.purge_trash(None).unwrap();
    assert!(matches!(db.get_page(p_old), Err(BackendError::NotFound(_))));
    assert!(db.get_page(p_recent.clone()).is_ok());
    assert!(db.get_page(p_active.clone()).is_ok());

    db.purge_trash(Some(p_recent.clone())).unwrap();
    assert!(matches!(
        db.get_page(p_recent),
        Err(BackendError::NotFound(_))
    ));
    assert!(db.get_page(p_active).is_ok());
}

#[test]
fn backup_14_copy_pruning_backup_if_due_and_restore_latest() {
    let temp = TempDirGuard::new("backup");
    let db_path = temp.db_path();
    let state = AppState::open_at(db_path.clone(), None).unwrap();

    let page_id = state
        .with_db(|db| {
            let nb = db.create_notebook("DSA".to_owned(), None)?;
            let sec = db.create_section(nb, "Trees".to_owned(), None)?;
            db.create_page(sec, "AVL Tree".to_owned(), None, None)
        })
        .unwrap();

    let start_ms = parse_utc_date_start_ms("2026-11-01").unwrap() + 12 * 3_600_000;
    state
        .with_db(|db| {
            for day in 0..18 {
                let ts = start_ms + day * MS_PER_DAY;
                run_backup(db.conn(), &db_path, ts)?;
            }
            Ok(())
        })
        .unwrap();

    let backups = list_backups(&db_path).unwrap();
    assert_eq!(backups.len(), 14);
    assert_eq!(backups.first().unwrap().date, "2026-11-05");
    assert_eq!(backups.last().unwrap().date, "2026-11-18");

    let latest_ms = start_ms + 17 * MS_PER_DAY;
    let skipped = state
        .with_db(|db| backup_if_due(db.conn(), &db_path, latest_ms + 6 * 3_600_000))
        .unwrap();
    assert_eq!(skipped, None);

    let created = state
        .with_db(|db| backup_if_due(db.conn(), &db_path, latest_ms + 25 * 3_600_000))
        .unwrap();
    assert!(created.is_some());
    assert_eq!(list_backups(&db_path).unwrap().len(), 14);
    assert_eq!(
        list_backups(&db_path).unwrap().last().unwrap().date,
        "2026-11-19"
    );

    let extra_page_id = state
        .with_db(|db| {
            let tree = db.list_tree()?;
            let sec_id = tree.notebooks[0].sections[0].id.clone();
            db.create_page(sec_id, "Post-Backup Page".to_owned(), None, None)
        })
        .unwrap();
    assert!(state
        .with_db(|db| db.get_page(extra_page_id.clone()))
        .is_ok());

    let restored_status = state.restore_latest_backup().unwrap();
    assert!(restored_status.integrity_ok);
    assert_eq!(restored_status.backup_count, 14);

    assert!(state.with_db(|db| db.get_page(page_id)).is_ok());
    assert!(matches!(
        state.with_db(|db| db.get_page(extra_page_id)),
        Err(BackendError::NotFound(_))
    ));

    let standalone_temp = TempDirGuard::new("restore-standalone");
    let standalone_db_path = standalone_temp.db_path();
    {
        let mut db = Database::open(&standalone_db_path).unwrap();
        let nb = db.create_notebook("BackupSource".to_owned(), None).unwrap();
        let sec = db.create_section(nb, "Sec".to_owned(), None).unwrap();
        db.create_page(sec, "Saved".to_owned(), None, None).unwrap();
        run_backup(db.conn(), &standalone_db_path, start_ms).unwrap();
    }
    std::fs::write(&standalone_db_path, b"not-a-sqlite-database").unwrap();
    let corrupt_state = AppState::from_parts(None, standalone_db_path.clone(), None);
    let corrupt_status = corrupt_state.get_db_status().unwrap();
    assert!(!corrupt_status.integrity_ok);
    assert_eq!(corrupt_status.backup_count, 1);

    let recovered_status = corrupt_state.restore_latest_backup().unwrap();
    assert!(recovered_status.integrity_ok);
    let tree = corrupt_state.with_db(|db| db.list_tree()).unwrap();
    assert_eq!(tree.notebooks[0].name, "BackupSource");

    let now_status = corrupt_state.run_backup_now().unwrap();
    assert!(now_status.integrity_ok);
    let today_suffix = format!("sumi-{}.db", format_utc_date(now_unix_ms()));
    assert!(now_status
        .last_backup_path
        .as_deref()
        .is_some_and(|p| p.ends_with(&today_suffix)));
    assert!(now_status.last_backup_at.is_some());
    assert!(now_status.backup_count >= 1);
    drop(corrupt_state);

    std::fs::write(&standalone_db_path, b"not-a-sqlite-database").unwrap();
    let reopened = restore_latest_backup(&standalone_db_path).unwrap();
    assert!(reopened.check_integrity());
    let reopened_tree = reopened.list_tree().unwrap();
    assert_eq!(reopened_tree.notebooks[0].name, "BackupSource");
}

#[test]
fn settings_and_resolve_db_path_and_choose_db_folder() {
    let temp = TempDirGuard::new("paths");
    let config_file = temp.path.join("appdata").join("Sumi").join("db_path.txt");
    let default_dir = temp.path.join("LocalNotes");

    let env_path = temp.path.join("override.db");
    assert_eq!(
        resolve_db_path_with(
            Some(OsStr::new(&env_path)),
            Some(&config_file),
            &default_dir
        ),
        env_path
    );

    assert_eq!(
        resolve_db_path_with(None, Some(&config_file), &default_dir),
        default_dir.join("sumi.db")
    );

    let folder_a = temp.path.join("FolderA");
    let folder_b = temp.path.join("FolderB");
    std::fs::create_dir_all(&folder_a).unwrap();
    let state = AppState::open_at(folder_a.join("sumi.db"), Some(config_file.clone())).unwrap();

    state
        .with_db(|db| {
            db.set_setting("theme".to_owned(), "dark".to_owned())?;
            db.set_setting("theme".to_owned(), "register".to_owned())?;
            let nb = db.create_notebook("MovedNotebook".to_owned(), None)?;
            let sec = db.create_section(nb, "Sec".to_owned(), None)?;
            db.create_page(sec, "MigratedPage".to_owned(), None, None)?;
            Ok(())
        })
        .unwrap();

    let status_b = state
        .choose_db_folder(folder_b.to_string_lossy().into_owned())
        .unwrap();
    assert!(status_b.integrity_ok);
    assert_eq!(PathBuf::from(&status_b.db_path), folder_b.join("sumi.db"));

    let resolved_after = resolve_db_path_with(None, Some(&config_file), &default_dir);
    assert_eq!(resolved_after, folder_b.join("sumi.db"));

    state
        .with_db(|db| {
            let settings = db.get_settings()?;
            assert_eq!(settings.get("theme").map(String::as_str), Some("register"));
            let tree = db.list_tree()?;
            assert_eq!(tree.notebooks[0].name, "MovedNotebook");
            assert_eq!(tree.notebooks[0].sections[0].pages[0].title, "MigratedPage");
            Ok(())
        })
        .unwrap();

    let folder_c = temp.path.join("FolderC");
    {
        let existing_c = Database::open(&folder_c.join("sumi.db")).unwrap();
        existing_c
            .create_notebook("ExistingInC".to_owned(), None)
            .unwrap();
    }
    state
        .choose_db_folder(folder_c.to_string_lossy().into_owned())
        .unwrap();
    state
        .with_db(|db| {
            let tree = db.list_tree()?;
            assert_eq!(tree.notebooks.len(), 1);
            assert_eq!(tree.notebooks[0].name, "ExistingInC");
            Ok(())
        })
        .unwrap();
}

#[test]
fn list_tree_1000_pages_under_100ms() {
    let temp = TempDirGuard::new("perf-1000");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let now = now_unix_ms();
    {
        let tx = db
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .unwrap();
        let doc =
            r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"blk","level":1}}]}"#;
        for n in 0..5 {
            let nb_id = format!("nb-{n:02}");
            tx.execute(
                "INSERT INTO notebooks (id, name, sort_key, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?4)",
                params![nb_id, format!("Notebook {n}"), format!("a{n}"), now],
            )
            .unwrap();
            for s in 0..4 {
                let sec_id = format!("sec-{n:02}-{s:02}");
                tx.execute(
                    "INSERT INTO sections (id, notebook_id, name, sort_key, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                    params![sec_id, nb_id, format!("Section {s}"), format!("a{s}"), now],
                )
                .unwrap();
                for p in 0..50 {
                    let page_id = format!("page-{n:02}-{s:02}-{p:03}");
                    let sort_key = format!("b{p:03}");
                    tx.execute(
                        "INSERT INTO pages (id, section_id, title, sort_key, template, doc_json, rev, created_at, updated_at, deleted_at)
                         VALUES (?1, ?2, ?3, ?4, NULL, ?5, 0, ?6, ?6, NULL)",
                        params![page_id, sec_id, format!("Page {p}"), sort_key, doc, now],
                    )
                    .unwrap();
                }
            }
        }
        tx.commit().unwrap();
    }

    let start = Instant::now();
    let tree = db.list_tree().unwrap();
    let elapsed = start.elapsed();

    let total_pages: usize = tree
        .notebooks
        .iter()
        .flat_map(|nb| &nb.sections)
        .map(|sec| sec.pages.len())
        .sum();
    assert_eq!(tree.notebooks.len(), 5);
    assert_eq!(total_pages, 1000);
    assert!(
        elapsed.as_millis() < 100,
        "list_tree took {} ms for 1,000 pages",
        elapsed.as_millis()
    );
}

#[test]
fn child_crash_entry() {
    let Ok(db_path_str) = std::env::var("SUMI_CRASH_TEST_DB") else {
        return;
    };
    let mut db = Database::open(Path::new(&db_path_str)).unwrap();
    let nb = db.create_notebook("CrashNB".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "CrashSec".to_owned(), None).unwrap();
    let page_a = db
        .create_page(sec.clone(), "Committed Page A".to_owned(), None, None)
        .unwrap();

    let rev = db
        .save_page(SavePagePayload {
            id: page_a.clone(),
            base_rev: 0,
            title: Some("Committed Page A".to_owned()),
            doc_json: r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"p-a","level":1},"content":[{"type":"text","text":"safe"}]}]}"#.to_owned(),
            ink_upserts: vec![],
            ink_deletes: vec![],
            sketch_upserts: vec![],
            sketch_deletes: vec![],
            headings: vec![],
        })
        .unwrap();
    assert_eq!(rev, 1);

    db.save_draft(page_a.clone(), vec![10, 20, 30, 40]).unwrap();

    let now = now_unix_ms();
    db.conn()
        .execute_batch(&format!(
            "BEGIN IMMEDIATE;
             UPDATE pages SET title = 'CORRUPTED_UNCOMMITTED' WHERE id = '{page_a}';
             INSERT INTO pages (id, section_id, title, sort_key, template, doc_json, rev, created_at, updated_at, deleted_at)
             VALUES ('page-uncommitted-b', '{sec}', 'Uncommitted Page B', 'z9', NULL, '{{}}', 0, {now}, {now}, NULL);
             UPDATE drafts SET strokes = X'FF00FF' WHERE page_id = '{page_a}';"
        ))
        .unwrap();

    std::process::abort();
}

#[test]
fn crash_recovery_child_process_abort() {
    let temp = TempDirGuard::new("crash-nf07");
    let db_path = temp.db_path();
    let exe = std::env::current_exe().unwrap();

    let status = Command::new(exe)
        .arg("--exact")
        .arg("child_crash_entry")
        .env("SUMI_CRASH_TEST_DB", &db_path)
        .status()
        .unwrap();

    assert!(!status.success(), "child process did not abort as expected");

    let db = Database::open(&db_path).unwrap();
    assert!(db.check_integrity());

    let tree = db.list_tree().unwrap();
    assert_eq!(tree.notebooks.len(), 1);
    assert_eq!(tree.notebooks[0].sections.len(), 1);
    let pages = &tree.notebooks[0].sections[0].pages;
    assert_eq!(pages.len(), 1);
    assert_eq!(pages[0].title, "Committed Page A");
    assert_eq!(pages[0].rev, 1);

    let page_a = db.get_page(pages[0].id.clone()).unwrap();
    assert_eq!(page_a.title, "Committed Page A");
    assert!(page_a.doc_json.contains("safe"));
    assert_eq!(
        db.get_draft(page_a.id.clone()).unwrap(),
        Some(vec![10, 20, 30, 40])
    );

    assert!(matches!(
        db.get_page("page-uncommitted-b".to_owned()),
        Err(BackendError::NotFound(_))
    ));
}

#[test]
fn serde_camel_case_contract_matches_frontend_types() {
    let payload_json = r#"{
        "id": "page-1",
        "baseRev": 3,
        "docJson": "{\"type\":\"doc\"}",
        "inkUpserts": [{
            "id": "ink-1",
            "pageId": "page-1",
            "sizeLevel": 1,
            "color": 0,
            "width": 10.5,
            "height": 8.0,
            "baseline": 6.0,
            "strokes": [1, 2, 3],
            "rawStrokes": [4, 5, 6],
            "recognizedText": null
        }],
        "inkDeletes": [],
        "sketchUpserts": [{
            "id": "sk-1",
            "pageId": "page-1",
            "anchorBlock": "blk-1",
            "heightLines": 2,
            "strokes": [7, 8]
        }],
        "sketchDeletes": [],
        "headings": [{
            "blockId": "blk-1",
            "level": 3,
            "text": "Heading",
            "position": 0
        }]
    }"#;
    let parsed: SavePagePayload = serde_json::from_str(payload_json).unwrap();
    assert_eq!(parsed.title, None);
    assert_eq!(parsed.base_rev, 3);
    assert_eq!(parsed.ink_upserts.len(), 1);
    assert_eq!(parsed.sketch_upserts.len(), 1);
    assert_eq!(parsed.headings.len(), 1);

    let kind_json = serde_json::to_string(&NodeKind::Section).unwrap();
    assert_eq!(kind_json, "\"section\"");

    let status = DbStatus {
        db_path: "C:\\LocalNotes\\sumi.db".to_owned(),
        integrity_ok: true,
        last_backup_path: None,
        last_backup_at: None,
        backup_count: 0,
    };
    let status_val = serde_json::to_value(&status).unwrap();
    assert!(status_val.get("dbPath").is_some());
    assert!(status_val.get("integrityOk").is_some());
    assert!(status_val.get("lastBackupPath").is_some());
    assert!(status_val.get("lastBackupAt").is_some());
    assert!(status_val.get("backupCount").is_some());

    let version_val = serde_json::to_value(&PageVersionSummary {
        id: 1,
        page_id: "p1".to_owned(),
        rev: 2,
        label: Some("v1".to_owned()),
        created_at: 100,
    })
    .unwrap();
    assert!(version_val.get("pageId").is_some());
    assert!(version_val.get("createdAt").is_some());

    let tree_val = serde_json::to_value(&TreeResponse {
        notebooks: vec![],
        trash: vec![],
    })
    .unwrap();
    assert!(tree_val.get("notebooks").is_some());
    assert!(tree_val.get("trash").is_some());

    let page_val = serde_json::to_value(&PageData {
        id: "p1".to_owned(),
        section_id: "s1".to_owned(),
        title: "T".to_owned(),
        sort_key: "a0".to_owned(),
        template: None,
        doc_json: "{}".to_owned(),
        rev: 0,
        created_at: 1,
        updated_at: 1,
        deleted_at: None,
        ink_words: vec![],
        sketches: vec![],
    })
    .unwrap();
    for key in [
        "sectionId",
        "sortKey",
        "docJson",
        "createdAt",
        "updatedAt",
        "deletedAt",
        "inkWords",
        "sketches",
    ] {
        assert!(page_val.get(key).is_some(), "missing {key}");
    }

    let template_val = serde_json::to_value(&TemplateRecord {
        id: "t1".to_owned(),
        name: "Custom".to_owned(),
        doc_json: "{}".to_owned(),
    })
    .unwrap();
    assert!(template_val.get("docJson").is_some());
}

fn collect_block_ids(node: &Value, ids: &mut Vec<String>) {
    if let Some(obj) = node.as_object() {
        if let Some(id) = obj
            .get("attrs")
            .and_then(Value::as_object)
            .and_then(|attrs| attrs.get("id"))
            .and_then(Value::as_str)
        {
            ids.push(id.to_owned());
        }
        for value in obj.values() {
            collect_block_ids(value, ids);
        }
    } else if let Some(items) = node.as_array() {
        for item in items {
            collect_block_ids(item, ids);
        }
    }
}

#[test]
fn templates_list_upsert_delete_and_page_instantiation() {
    let temp = TempDirGuard::new("templates");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let seeded = db.list_templates().unwrap();
    let mut seeded_ids: Vec<&str> = seeded.iter().map(|t| t.id.as_str()).collect();
    seeded_ids.sort_unstable();
    assert_eq!(
        seeded_ids,
        vec!["algorithm", "blank", "rust-concept", "system-design"]
    );
    let seeded_names: Vec<&str> = seeded.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(
        seeded_names,
        vec!["Algorithm topic", "Blank", "Rust concept", "System design"]
    );

    assert!(matches!(
        db.upsert_template(
            "   ".to_owned(),
            "Empty ID".to_owned(),
            r#"{"type":"doc","content":[]}"#.to_owned()
        ),
        Err(BackendError::InvalidInput(_))
    ));
    assert!(matches!(
        db.upsert_template(
            "custom".to_owned(),
            "   ".to_owned(),
            r#"{"type":"doc","content":[]}"#.to_owned()
        ),
        Err(BackendError::InvalidInput(_))
    ));
    assert!(db
        .upsert_template(
            "custom".to_owned(),
            "Bad JSON".to_owned(),
            "{not-json".to_owned()
        )
        .is_err());
    assert!(matches!(
        db.upsert_template(
            "custom".to_owned(),
            "Not Doc".to_owned(),
            r#"{"type":"paragraph","content":[]}"#.to_owned()
        ),
        Err(BackendError::InvalidInput(_))
    ));

    let custom_doc_v1 = r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000901","level":3},"content":[{"type":"text","text":"Main "},{"type":"text","text":"Title"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000902","level":2},"content":[{"type":"text","text":"Sub section"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000903","level":1},"content":[{"type":"text","text":"Body"}]}]}"#.to_owned();
    let created = db
        .upsert_template(
            "custom-notes".to_owned(),
            "Custom notes".to_owned(),
            custom_doc_v1,
        )
        .unwrap();
    assert_eq!(created.id, "custom-notes");
    assert_eq!(created.name, "Custom notes");
    assert_eq!(db.list_templates().unwrap().len(), 5);

    let custom_doc_v2 = r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000911","level":3},"content":[{"type":"text","text":"Updated "},{"type":"text","text":"Heading"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000912","level":2},"content":[{"type":"text","text":"Details"}]}]}"#.to_owned();
    let updated = db
        .upsert_template(
            "custom-notes".to_owned(),
            "Custom notes v2".to_owned(),
            custom_doc_v2,
        )
        .unwrap();
    assert_eq!(updated.name, "Custom notes v2");
    let listed = db.list_templates().unwrap();
    assert_eq!(listed.len(), 5);
    assert!(listed
        .iter()
        .any(|t| t.id == "custom-notes" && t.name == "Custom notes v2"));

    let nb = db.create_notebook("Study".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "Topics".to_owned(), None).unwrap();

    let p1 = db
        .create_page(
            sec.clone(),
            "Algo 1".to_owned(),
            Some("algorithm".to_owned()),
            None,
        )
        .unwrap();
    let p2 = db
        .create_page(
            sec.clone(),
            "Algo 2".to_owned(),
            Some("algorithm".to_owned()),
            None,
        )
        .unwrap();
    let p3 = db
        .create_page(
            sec,
            "Custom Page".to_owned(),
            Some("custom-notes".to_owned()),
            None,
        )
        .unwrap();

    let algo_tpl_doc: Value = serde_json::from_str(
        &seeded
            .iter()
            .find(|t| t.id == "algorithm")
            .unwrap()
            .doc_json,
    )
    .unwrap();
    let mut tpl_ids = Vec::new();
    collect_block_ids(&algo_tpl_doc, &mut tpl_ids);

    let p1_doc: Value = serde_json::from_str(&db.get_page(p1.clone()).unwrap().doc_json).unwrap();
    let p2_doc: Value = serde_json::from_str(&db.get_page(p2.clone()).unwrap().doc_json).unwrap();
    assert_valid_tiptap_node(&p1_doc);
    assert_valid_tiptap_node(&p2_doc);

    let mut p1_ids = Vec::new();
    let mut p2_ids = Vec::new();
    collect_block_ids(&p1_doc, &mut p1_ids);
    collect_block_ids(&p2_doc, &mut p2_ids);

    assert_eq!(p1_ids.len(), tpl_ids.len());
    assert_eq!(p2_ids.len(), tpl_ids.len());
    let tpl_set: HashSet<&str> = tpl_ids.iter().map(String::as_str).collect();
    let p1_set: HashSet<&str> = p1_ids.iter().map(String::as_str).collect();
    let p2_set: HashSet<&str> = p2_ids.iter().map(String::as_str).collect();
    assert_eq!(p1_set.len(), p1_ids.len());
    assert_eq!(p2_set.len(), p2_ids.len());
    assert!(p1_set.is_disjoint(&tpl_set));
    assert!(p2_set.is_disjoint(&tpl_set));
    assert!(p1_set.is_disjoint(&p2_set));
    for id in p1_ids.iter().chain(p2_ids.iter()) {
        assert!(ulid::Ulid::from_string(id).is_ok(), "invalid ulid {id}");
    }

    let fetch_headings = |page_id: &str| -> Vec<HeadingRecord> {
        let mut stmt = db
            .conn()
            .prepare(
                "SELECT block_id, level, text, position
                 FROM headings
                 WHERE page_id = ?1
                 ORDER BY position ASC",
            )
            .unwrap();
        stmt.query_map([page_id], |row| {
            Ok(HeadingRecord {
                block_id: row.get(0)?,
                level: row.get(1)?,
                text: row.get(2)?,
                position: row.get(3)?,
            })
        })
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap()
    };

    let p1_headings = fetch_headings(&p1);
    assert_eq!(p1_headings.len(), 2);
    assert_eq!(p1_headings[0].level, 2);
    assert_eq!(p1_headings[0].text.as_deref(), Some("Intuition"));
    assert_eq!(p1_headings[0].position, 0);
    assert_eq!(p1_headings[1].level, 2);
    assert_eq!(p1_headings[1].text.as_deref(), Some("Implementation"));
    assert_eq!(p1_headings[1].position, 1);
    assert!(p1_set.contains(p1_headings[0].block_id.as_str()));
    assert!(p1_set.contains(p1_headings[1].block_id.as_str()));

    let p3_headings = fetch_headings(&p3);
    assert_eq!(p3_headings.len(), 2);
    assert_eq!(p3_headings[0].level, 1);
    assert_eq!(p3_headings[0].text.as_deref(), Some("Updated Heading"));
    assert_eq!(p3_headings[0].position, 0);
    assert_eq!(p3_headings[1].level, 2);
    assert_eq!(p3_headings[1].text.as_deref(), Some("Details"));
    assert_eq!(p3_headings[1].position, 1);

    db.delete_template("custom-notes".to_owned()).unwrap();
    assert_eq!(db.list_templates().unwrap().len(), 4);
    assert!(matches!(
        db.delete_template("custom-notes".to_owned()),
        Err(BackendError::NotFound(_))
    ));
}

#[test]
fn get_version_snapshot_returns_saved_snapshot_after_later_edits() {
    let temp = TempDirGuard::new("version-snapshot");
    let mut db = Database::open(&temp.db_path()).unwrap();

    let nb = db.create_notebook("NB".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "SEC".to_owned(), None).unwrap();
    let page_id = db
        .create_page(sec, "Original Title".to_owned(), None, None)
        .unwrap();

    let doc_v1 = r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"blk-1","level":1},"content":[{"type":"text","text":"snapshot body"}]}]}"#.to_owned();
    let ink1 = InkWordRecord {
        id: "ink-snap-1".to_owned(),
        page_id: page_id.clone(),
        size_level: 1,
        color: 0,
        width: 24.0,
        height: 12.0,
        baseline: 9.0,
        strokes: sample_ink_bytes(),
        raw_strokes: sample_ink_bytes(),
        recognized_text: Some("hello".to_owned()),
    };
    let ink2 = InkWordRecord {
        id: "ink-snap-2".to_owned(),
        page_id: page_id.clone(),
        size_level: 1,
        color: 1,
        width: 28.0,
        height: 12.0,
        baseline: 9.0,
        strokes: sample_ink_bytes(),
        raw_strokes: sample_ink_bytes(),
        recognized_text: Some("world".to_owned()),
    };
    let sketch1 = SketchRecord {
        id: "sk-snap-1".to_owned(),
        page_id: page_id.clone(),
        anchor_block: "blk-1".to_owned(),
        height_lines: 3,
        strokes: sample_ink_bytes(),
    };

    db.save_page(SavePagePayload {
        id: page_id.clone(),
        base_rev: 0,
        title: Some("Saved Snapshot Title".to_owned()),
        doc_json: doc_v1.clone(),
        ink_upserts: vec![ink1, ink2],
        ink_deletes: vec![],
        sketch_upserts: vec![sketch1],
        sketch_deletes: vec![],
        headings: vec![],
    })
    .unwrap();

    let version_id = db
        .checkpoint(page_id.clone(), Some("v1-checkpoint".to_owned()))
        .unwrap();

    let doc_v2 = r#"{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"blk-2","level":1},"content":[{"type":"text","text":"edited later"}]}]}"#.to_owned();
    db.save_page(SavePagePayload {
        id: page_id.clone(),
        base_rev: 1,
        title: Some("Edited Current Title".to_owned()),
        doc_json: doc_v2,
        ink_upserts: vec![],
        ink_deletes: vec!["ink-snap-1".to_owned(), "ink-snap-2".to_owned()],
        sketch_upserts: vec![],
        sketch_deletes: vec!["sk-snap-1".to_owned()],
        headings: vec![],
    })
    .unwrap();

    let snapshot = db.get_version_snapshot(version_id).unwrap();
    assert_eq!(snapshot.id, version_id);
    assert_eq!(snapshot.page_id, page_id);
    assert_eq!(snapshot.rev, 1);
    assert_eq!(snapshot.label.as_deref(), Some("v1-checkpoint"));
    assert_eq!(snapshot.title, "Edited Current Title");
    assert_eq!(snapshot.doc_json, doc_v1);
    assert_eq!(snapshot.ink_word_count, 2);
    assert_eq!(snapshot.sketch_count, 1);

    assert!(matches!(
        db.get_version_snapshot(999_999),
        Err(BackendError::NotFound(_))
    ));
}
