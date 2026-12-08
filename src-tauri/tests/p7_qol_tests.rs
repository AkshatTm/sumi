use std::path::PathBuf;

use ink_core::codec::encode_strokes;
use ink_core::{Point, Stroke};
use serde_json::{json, Value};
use sumi_lib::db::images::{base64_decode, base64_encode, MAX_IMAGE_BYTES};
use sumi_lib::db::models::{InkWordRecord, SavePagePayload, SketchRecord};
use sumi_lib::db::Database;
use sumi_lib::error::BackendError;
use sumi_lib::export::{build_page_html_with_images, export_page_markdown, page_images};

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sumi-p7-qol-{}-{}",
            std::process::id(),
            ulid::Ulid::new()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self { path: dir }
    }

    fn db_path(&self) -> PathBuf {
        self.path.join("sumi.db")
    }

    fn out_dir(&self) -> PathBuf {
        self.path.join("out")
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

fn open_db(temp: &TempDirGuard) -> Database {
    Database::open(&temp.db_path()).unwrap()
}

fn seed_page(db: &mut Database, title: &str) -> (String, String) {
    let notebook = db.create_notebook("Notes".to_owned(), None).unwrap();
    let section = db
        .create_section(notebook, "General".to_owned(), None)
        .unwrap();
    let page = db
        .create_page(section.clone(), title.to_owned(), None, None)
        .unwrap();
    (section, page)
}

fn stroke_blob() -> Vec<u8> {
    let points = (0..8)
        .map(|index| Point {
            x: index as f32 * 2.0,
            y: index as f32,
            t: index as f32,
        })
        .collect();
    encode_strokes(&[Stroke { points }])
}

fn save_doc(
    db: &mut Database,
    page_id: &str,
    doc: &Value,
    ink: Vec<InkWordRecord>,
    sketches: Vec<SketchRecord>,
) {
    let rev = db.get_page(page_id.to_owned()).unwrap().rev;
    db.save_page(SavePagePayload {
        id: page_id.to_owned(),
        base_rev: rev,
        title: None,
        doc_json: doc.to_string(),
        ink_upserts: ink,
        ink_deletes: vec![],
        sketch_upserts: sketches,
        sketch_deletes: vec![],
        headings: vec![],
    })
    .unwrap();
}

const PNG_BYTES: [u8; 12] = [137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3];

#[test]
fn migration_creates_images_and_page_meta() {
    let temp = TempDirGuard::new();
    let db = open_db(&temp);
    let tables: Vec<String> = {
        let mut stmt = db
            .conn()
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
            .unwrap();
        stmt.query_map([], |row| row.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    };
    assert!(tables.contains(&"images".to_owned()));
    assert!(tables.contains(&"page_meta".to_owned()));
}

#[test]
fn base64_round_trips_every_padding_length() {
    for len in 0..8usize {
        let bytes: Vec<u8> = (0..len as u8).map(|byte| byte.wrapping_mul(37)).collect();
        let encoded = base64_encode(&bytes);
        assert_eq!(base64_decode(&encoded).unwrap(), bytes);
    }
    assert_eq!(base64_encode(b"Man"), "TWFu");
    assert_eq!(base64_encode(b"Ma"), "TWE=");
    assert!(base64_decode("not base64!").is_err());
}

#[test]
fn save_and_get_image_round_trips() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Image page");
    let id = db
        .save_image(page, "image/png".to_owned(), 4, 3, PNG_BYTES.to_vec())
        .unwrap();
    let payload = db.get_image(id).unwrap();
    assert_eq!(payload.mime, "image/png");
    assert_eq!((payload.width, payload.height), (4, 3));
    assert_eq!(base64_decode(&payload.data_base64).unwrap(), PNG_BYTES);
}

#[test]
fn save_image_rejects_oversize_unknown_mime_and_missing_page() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Image page");
    let too_big = vec![0u8; MAX_IMAGE_BYTES + 1];
    assert!(matches!(
        db.save_image(page.clone(), "image/png".to_owned(), 1, 1, too_big),
        Err(BackendError::InvalidInput(_))
    ));
    assert!(matches!(
        db.save_image(page, "text/html".to_owned(), 1, 1, vec![1]),
        Err(BackendError::InvalidInput(_))
    ));
    assert!(matches!(
        db.save_image("missing".to_owned(), "image/png".to_owned(), 1, 1, vec![1]),
        Err(BackendError::NotFound(_))
    ));
}

#[test]
fn images_are_deleted_with_their_page() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Doomed");
    let id = db
        .save_image(page.clone(), "image/png".to_owned(), 1, 1, vec![1, 2, 3])
        .unwrap();
    db.set_page_starred(page.clone(), true).unwrap();
    db.trash_page(page.clone()).unwrap();
    db.purge_trash(Some(page)).unwrap();
    assert!(matches!(db.get_image(id), Err(BackendError::NotFound(_))));
    assert!(db.list_page_meta().unwrap().is_empty());
}
#[test]
fn page_meta_stores_star_and_zoom() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Starred");
    assert!(db.list_page_meta().unwrap().is_empty());
    db.set_page_starred(page.clone(), true).unwrap();
    db.set_page_zoom(page.clone(), 1.5).unwrap();
    let meta = db.list_page_meta().unwrap();
    assert_eq!(meta.len(), 1);
    assert!(meta[0].starred);
    assert_eq!(meta[0].zoom, Some(1.5));
    db.set_page_starred(page.clone(), false).unwrap();
    let meta = db.list_page_meta().unwrap();
    assert!(!meta[0].starred);
    assert_eq!(meta[0].zoom, Some(1.5));
}

#[test]
fn page_zoom_is_validated() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Zoom");
    for bad in [0.1, 5.0, f64::NAN] {
        assert!(matches!(
            db.set_page_zoom(page.clone(), bad),
            Err(BackendError::InvalidInput(_))
        ));
    }
    assert!(matches!(
        db.set_page_starred("missing".to_owned(), true),
        Err(BackendError::NotFound(_))
    ));
}

#[test]
fn duplicate_copies_doc_ink_sketches_and_images() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (section, page) = seed_page(&mut db, "Original");
    let word_id = ulid::Ulid::new().to_string();
    let sketch_id = ulid::Ulid::new().to_string();
    let image_id = db
        .save_image(
            page.clone(),
            "image/png".to_owned(),
            2,
            2,
            PNG_BYTES.to_vec(),
        )
        .unwrap();
    let doc = json!({
        "type": "doc",
        "content": [
            {"type": "paragraph", "attrs": {"id": "p1", "level": 1}, "content": [
                {"type": "text", "text": "hello"},
                {"type": "inkWord", "attrs": {"id": word_id}}
            ]},
            {"type": "sketch", "attrs": {"id": sketch_id, "heightLines": 4, "rev": 1}},
            {"type": "image", "attrs": {"imageId": image_id, "width": 200}}
        ]
    });
    let bytes = stroke_blob();
    save_doc(
        &mut db,
        &page,
        &doc,
        vec![InkWordRecord {
            id: word_id.clone(),
            page_id: page.clone(),
            size_level: 1,
            color: 0,
            width: 20.0,
            height: 10.0,
            baseline: 8.0,
            strokes: bytes.clone(),
            raw_strokes: bytes.clone(),
            recognized_text: Some("hello".to_owned()),
        }],
        vec![SketchRecord {
            id: sketch_id.clone(),
            page_id: page.clone(),
            anchor_block: "self".to_owned(),
            height_lines: 4,
            strokes: bytes,
        }],
    );

    let copy_id = db.duplicate_page(page.clone()).unwrap();
    assert_ne!(copy_id, page);
    let copy = db.get_page(copy_id.clone()).unwrap();
    let original = db.get_page(page.clone()).unwrap();

    assert_eq!(copy.title, "Original (copy)");
    assert_eq!(copy.section_id, section);
    assert_eq!(copy.rev, 0);
    assert!(copy.sort_key > original.sort_key);
    assert_eq!(copy.ink_words.len(), 1);
    assert_eq!(copy.sketches.len(), 1);
    assert_eq!(copy.ink_words[0].recognized_text.as_deref(), Some("hello"));
    assert_ne!(copy.ink_words[0].id, word_id);
    assert_ne!(copy.sketches[0].id, sketch_id);
    assert!(copy.doc_json.contains(&copy.ink_words[0].id));
    assert!(copy.doc_json.contains(&copy.sketches[0].id));
    assert!(!copy.doc_json.contains(&word_id));
    assert!(!copy.doc_json.contains(&image_id));

    let copy_images = db.list_page_images(&copy_id).unwrap();
    assert_eq!(copy_images.len(), 1);
    assert_eq!(copy_images[0].data, PNG_BYTES);
    assert!(copy.doc_json.contains(&copy_images[0].id));
    assert_eq!(db.get_page(page).unwrap().ink_words.len(), 1);
}

#[test]
fn duplicate_survives_original_being_purged() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Source");
    db.save_image(page.clone(), "image/png".to_owned(), 1, 1, vec![9, 9, 9])
        .unwrap();
    let copy = db.duplicate_page(page.clone()).unwrap();
    db.trash_page(page.clone()).unwrap();
    db.purge_trash(Some(page)).unwrap();
    assert_eq!(db.list_page_images(&copy).unwrap().len(), 1);
}

#[test]
fn duplicate_rejects_missing_and_trashed_pages() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Gone");
    assert!(matches!(
        db.duplicate_page("missing".to_owned()),
        Err(BackendError::NotFound(_))
    ));
    db.trash_page(page.clone()).unwrap();
    assert!(matches!(
        db.duplicate_page(page),
        Err(BackendError::NotFound(_))
    ));
}

#[test]
fn duplicating_twice_keeps_unique_ordered_sort_keys() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (section, page) = seed_page(&mut db, "Twice");
    let first = db.duplicate_page(page.clone()).unwrap();
    let second = db.duplicate_page(page).unwrap();
    let tree = db.list_tree().unwrap();
    let pages = &tree.notebooks[0]
        .sections
        .iter()
        .find(|candidate| candidate.id == section)
        .unwrap()
        .pages;
    let keys: Vec<&str> = pages.iter().map(|page| page.sort_key.as_str()).collect();
    let mut sorted = keys.clone();
    sorted.sort_unstable();
    sorted.dedup();
    assert_eq!(sorted.len(), 3);
    assert!(pages.iter().any(|page| page.id == first));
    assert!(pages.iter().any(|page| page.id == second));
}

#[test]
fn duplicate_is_searchable() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Searchable");
    let doc = json!({"type": "doc", "content": [
        {"type": "paragraph", "attrs": {"id": "p1", "level": 1},
         "content": [{"type": "text", "text": "zebracrossing"}]}
    ]});
    save_doc(&mut db, &page, &doc, vec![], vec![]);
    let copy = db.duplicate_page(page).unwrap();
    let hits = db.search("zebracrossing", None).unwrap();
    assert!(hits.iter().any(|hit| hit.page_id == copy));
}

#[test]
fn todo_items_are_indexed_for_search() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Tasks");
    let doc = json!({"type": "doc", "content": [
        {"type": "todoItem", "attrs": {"checked": false},
         "content": [{"type": "text", "text": "buyquokkafood"}]}
    ]});
    save_doc(&mut db, &page, &doc, vec![], vec![]);
    let hits = db.search("buyquokkafood", None).unwrap();
    assert!(hits.iter().any(|hit| hit.page_id == page));
}

#[test]
fn markdown_export_writes_todo_checkboxes() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Tasks");
    let doc = json!({"type": "doc", "content": [
        {"type": "todoItem", "attrs": {"checked": false},
         "content": [{"type": "text", "text": "open task"}]},
        {"type": "todoItem", "attrs": {"checked": true},
         "content": [{"type": "text", "text": "done task"}]},
        {"type": "paragraph", "attrs": {"id": "p1", "level": 1},
         "content": [{"type": "text", "text": "after"}]}
    ]});
    save_doc(&mut db, &page, &doc, vec![], vec![]);
    let out = temp.out_dir();
    let path = export_page_markdown(&db, &page, out.to_str().unwrap()).unwrap();
    let markdown = std::fs::read_to_string(path).unwrap();
    assert!(markdown.contains("- [ ] open task\n- [x] done task\n\nafter"));
}

#[test]
fn markdown_export_writes_image_assets() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Pictures");
    let image_id = db
        .save_image(
            page.clone(),
            "image/jpeg".to_owned(),
            2,
            2,
            vec![7, 8, 9, 10],
        )
        .unwrap();
    let doc = json!({"type": "doc", "content": [
        {"type": "image", "attrs": {"imageId": image_id, "width": 320}}
    ]});
    save_doc(&mut db, &page, &doc, vec![], vec![]);
    let out = temp.out_dir();
    let path = export_page_markdown(&db, &page, out.to_str().unwrap()).unwrap();
    let markdown = std::fs::read_to_string(path).unwrap();
    assert!(markdown.contains(&format!("![](assets/{image_id}.jpg)")));
    let asset = std::fs::read(out.join("assets").join(format!("{image_id}.jpg"))).unwrap();
    assert_eq!(asset, vec![7, 8, 9, 10]);
}

#[test]
fn html_export_embeds_images_and_todos() {
    let temp = TempDirGuard::new();
    let mut db = open_db(&temp);
    let (_, page) = seed_page(&mut db, "Both");
    let image_id = db
        .save_image(page.clone(), "image/png".to_owned(), 2, 2, vec![1, 2, 3])
        .unwrap();
    let doc = json!({"type": "doc", "content": [
        {"type": "image", "attrs": {"imageId": image_id, "width": 100}},
        {"type": "todoItem", "attrs": {"checked": true},
         "content": [{"type": "text", "text": "ship it"}]}
    ]});
    save_doc(&mut db, &page, &doc, vec![], vec![]);
    let data = db.get_page(page.clone()).unwrap();
    let images = page_images(&db, &page).unwrap();
    let html = build_page_html_with_images(&data, &images).unwrap();
    assert!(html.contains("data:image/png;base64,AQID"));
    assert!(html.contains("<input type=\"checkbox\" disabled checked> ship it"));
}
