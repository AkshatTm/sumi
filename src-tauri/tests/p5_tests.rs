use ink_core::{
    normalize_line, Calibration, CommitResult, FixtureLine, LayoutParams, Point, SizeLevel, Stroke,
};
use sumi_lib::recognition::{
    check_recognition_availability, recognize_strokes, RecognitionOutcome,
};

use std::path::PathBuf;

use ink_core::codec::encode_strokes;
use serde_json::{json, Value};
use sumi_lib::db::models::{InkWordRecord, SavePagePayload, SearchMatchField};
use sumi_lib::db::Database;

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sumi-p5-{prefix}-{}-{}",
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

fn open_db(temp: &TempDirGuard) -> (Database, String) {
    let db = Database::open(&temp.db_path()).unwrap();
    let nb = db.create_notebook("Notebook".to_owned(), None).unwrap();
    let sec = db.create_section(nb, "Section".to_owned(), None).unwrap();
    (db, sec)
}

fn new_page(db: &mut Database, section: &str, title: &str) -> String {
    db.create_page(section.to_owned(), title.to_owned(), None, None)
        .unwrap()
}

fn paragraph(text: &str) -> Value {
    json!({
        "type": "paragraph",
        "attrs": {"id": ulid::Ulid::new().to_string(), "level": 1},
        "content": [{"type": "text", "text": text}]
    })
}

fn code_block(text: &str) -> Value {
    json!({
        "type": "codeBlock",
        "attrs": {"id": ulid::Ulid::new().to_string(), "language": "rust"},
        "content": [{"type": "text", "text": text}]
    })
}

fn callout(kind: &str, text: &str) -> Value {
    json!({
        "type": "callout",
        "attrs": {"id": ulid::Ulid::new().to_string(), "kind": kind},
        "content": [paragraph(text)]
    })
}

fn linking_paragraph(target_page_id: &str) -> Value {
    json!({
        "type": "paragraph",
        "attrs": {"id": ulid::Ulid::new().to_string(), "level": 1},
        "content": [{
            "type": "text",
            "text": "see other page",
            "marks": [{
                "type": "pageLink",
                "attrs": {
                    "href": format!("sumi://page/{target_page_id}"),
                    "pageId": target_page_id
                }
            }]
        }]
    })
}

fn doc_of(blocks: Vec<Value>) -> String {
    json!({"type": "doc", "content": blocks}).to_string()
}

fn save_doc(db: &mut Database, page_id: &str, doc_json: String) {
    let rev = db.get_page(page_id.to_owned()).unwrap().rev;
    db.save_page(SavePagePayload {
        id: page_id.to_owned(),
        base_rev: rev,
        title: None,
        doc_json,
        ink_upserts: vec![],
        ink_deletes: vec![],
        sketch_upserts: vec![],
        sketch_deletes: vec![],
        headings: vec![],
    })
    .unwrap();
}

fn save_doc_with_ink(db: &mut Database, page_id: &str, doc_json: String, word_id: &str) {
    let rev = db.get_page(page_id.to_owned()).unwrap().rev;
    let bytes = encode_strokes(&[Stroke {
        points: vec![
            Point {
                x: 0.0,
                y: 0.0,
                t: 0.0,
            },
            Point {
                x: 10.0,
                y: 3.0,
                t: 8.0,
            },
        ],
    }]);
    db.save_page(SavePagePayload {
        id: page_id.to_owned(),
        base_rev: rev,
        title: None,
        doc_json,
        ink_upserts: vec![InkWordRecord {
            id: word_id.to_owned(),
            page_id: page_id.to_owned(),
            size_level: 1,
            color: 0,
            width: 30.0,
            height: 12.0,
            baseline: 9.0,
            strokes: bytes.clone(),
            raw_strokes: bytes,
            recognized_text: None,
        }],
        ink_deletes: vec![],
        sketch_upserts: vec![],
        sketch_deletes: vec![],
        headings: vec![],
    })
    .unwrap();
}

fn hit_field(db: &Database, query: &str, page_id: &str) -> Option<SearchMatchField> {
    db.search(query, None)
        .unwrap()
        .into_iter()
        .find(|hit| hit.page_id == page_id)
        .map(|hit| hit.matched_field)
}

#[test]
fn search_matches_page_title() {
    let temp = TempDirGuard::new("title");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Quicksort Notes");
    assert_eq!(
        hit_field(&db, "quicksort", &page),
        Some(SearchMatchField::Title)
    );
}

#[test]
fn search_matches_body_text() {
    let temp = TempDirGuard::new("body");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(
        &mut db,
        &page,
        doc_of(vec![paragraph("The pivot partitions the array")]),
    );
    assert_eq!(hit_field(&db, "pivot", &page), Some(SearchMatchField::Body));
}

#[test]
fn search_matches_code_block_content() {
    let temp = TempDirGuard::new("code");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(
        &mut db,
        &page,
        doc_of(vec![code_block("fn heapify(items: &mut [i32]) {}")]),
    );
    assert_eq!(
        hit_field(&db, "heapify", &page),
        Some(SearchMatchField::Code)
    );
}

#[test]
fn search_matches_callout_content() {
    let temp = TempDirGuard::new("callout");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(
        &mut db,
        &page,
        doc_of(vec![callout("key", "Remember the loop invariant")]),
    );
    assert_eq!(
        hit_field(&db, "invariant", &page),
        Some(SearchMatchField::Callout)
    );
}

#[test]
fn search_prefix_matches_partial_word() {
    let temp = TempDirGuard::new("prefix");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(
        &mut db,
        &page,
        doc_of(vec![paragraph("Divide and conquer")]),
    );
    assert_eq!(hit_field(&db, "conq", &page), Some(SearchMatchField::Body));
}

#[test]
fn search_with_unrelated_term_returns_no_hits() {
    let temp = TempDirGuard::new("nohit");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(
        &mut db,
        &page,
        doc_of(vec![paragraph("Divide and conquer")]),
    );
    assert!(db.search("zebra", None).unwrap().is_empty());
}

#[test]
fn callout_kind_filter_restricts_results_to_that_kind() {
    let temp = TempDirGuard::new("kind");
    let (mut db, sec) = open_db(&temp);
    let key_page = new_page(&mut db, &sec, "Key page");
    let warn_page = new_page(&mut db, &sec, "Warn page");
    save_doc(
        &mut db,
        &key_page,
        doc_of(vec![callout("key", "shared phrase alpha")]),
    );
    save_doc(
        &mut db,
        &warn_page,
        doc_of(vec![callout("warn", "shared phrase beta")]),
    );

    let all = db.search("shared", None).unwrap();
    assert!(all.iter().any(|h| h.page_id == key_page));
    assert!(all.iter().any(|h| h.page_id == warn_page));

    let only_key = db.search("shared", Some("key")).unwrap();
    assert_eq!(only_key.len(), 1);
    assert_eq!(only_key[0].page_id, key_page);
    assert_eq!(only_key[0].matched_field, SearchMatchField::Callout);

    let only_warn = db.search("shared", Some("warn")).unwrap();
    assert_eq!(only_warn.len(), 1);
    assert_eq!(only_warn[0].page_id, warn_page);
}

#[test]
fn callout_kind_filter_without_query_lists_pages_with_that_kind() {
    let temp = TempDirGuard::new("kindonly");
    let (mut db, sec) = open_db(&temp);
    let key_page = new_page(&mut db, &sec, "Key page");
    let warn_page = new_page(&mut db, &sec, "Warn page");
    save_doc(&mut db, &key_page, doc_of(vec![callout("key", "alpha")]));
    save_doc(&mut db, &warn_page, doc_of(vec![callout("warn", "beta")]));

    let hits = db.search("", Some("warn")).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].page_id, warn_page);
}

#[test]
fn punctuation_heavy_queries_do_not_error() {
    let temp = TempDirGuard::new("punct");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(
        &mut db,
        &page,
        doc_of(vec![
            paragraph("c++ foo-bar (baz) qux"),
            callout("key", "foo bar"),
        ]),
    );

    let queries = [
        "\"",
        "\"foo",
        "foo\"",
        "\"foo bar\"",
        "foo-bar",
        "-foo",
        "foo*",
        "*",
        "**",
        "foo:bar",
        ":",
        "(",
        ")",
        "(foo",
        "foo)",
        "(foo OR",
        "foo AND",
        "NOT",
        "NEAR(foo bar)",
        "c++",
        "' OR 1=1 --",
        "foo\u{0}bar",
        "",
        "   ",
        "\t\n",
    ];
    for query in queries {
        assert!(db.search(query, None).is_ok(), "query {query:?} failed");
        assert!(
            db.search(query, Some("key")).is_ok(),
            "query {query:?} with kind failed"
        );
    }
}

#[test]
fn blank_query_without_kind_returns_empty() {
    let temp = TempDirGuard::new("blank");
    let (mut db, sec) = open_db(&temp);
    new_page(&mut db, &sec, "Anything");
    assert!(db.search("", None).unwrap().is_empty());
    assert!(db.search("   ", None).unwrap().is_empty());
}

#[test]
fn punctuation_in_query_still_finds_words() {
    let temp = TempDirGuard::new("punctfind");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(&mut db, &page, doc_of(vec![paragraph("foo bar baz")]));
    assert_eq!(
        hit_field(&db, "\"foo\" -bar:", &page),
        Some(SearchMatchField::Body)
    );
}

#[test]
fn trashed_pages_are_excluded_from_search_and_return_after_restore() {
    let temp = TempDirGuard::new("trashsearch");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Heapsort");
    save_doc(&mut db, &page, doc_of(vec![paragraph("heap property")]));
    assert!(hit_field(&db, "heap", &page).is_some());

    db.trash_page(page.clone()).unwrap();
    assert!(db.search("heap", None).unwrap().is_empty());
    assert!(db.search("heapsort", None).unwrap().is_empty());

    db.restore_page(page.clone()).unwrap();
    assert!(hit_field(&db, "heap", &page).is_some());
}

#[test]
fn ink_only_mergesort_found_after_update_ink_recognized_text() {
    let temp = TempDirGuard::new("inkone");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Handwritten");
    save_doc_with_ink(
        &mut db,
        &page,
        doc_of(vec![paragraph("nothing relevant here")]),
        "ink-word-1",
    );
    assert!(db.search("mergesort", None).unwrap().is_empty());

    let touched_page = db
        .update_ink_recognized_text("ink-word-1", "mergesort")
        .unwrap();
    assert_eq!(touched_page, page);

    let hits = db.search("mergesort", None).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].page_id, page);
    assert_eq!(hits[0].matched_field, SearchMatchField::Ink);
}

#[test]
fn ink_only_mergesort_found_after_apply_recognized_ink_batch() {
    let temp = TempDirGuard::new("inkbatch");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Handwritten");
    save_doc_with_ink(
        &mut db,
        &page,
        doc_of(vec![paragraph("nothing relevant here")]),
        "ink-word-2",
    );

    let pending = db.list_pending_ink_words(Some(&page), 10).unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(db.count_pending_ink_words().unwrap(), 1);

    let updates = vec![(
        pending[0].id.clone(),
        pending[0].page_id.clone(),
        pending[0].strokes.clone(),
        "Mergesort".to_owned(),
    )];
    assert_eq!(db.apply_recognized_ink_batch(&updates).unwrap(), 1);
    assert_eq!(db.count_pending_ink_words().unwrap(), 0);

    let hits = db.search("mergesort", None).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].page_id, page);
    assert_eq!(hits[0].matched_field, SearchMatchField::Ink);
}

#[test]
fn recognized_ink_on_trashed_page_is_not_searchable() {
    let temp = TempDirGuard::new("inktrash");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Handwritten");
    save_doc_with_ink(
        &mut db,
        &page,
        doc_of(vec![paragraph("nothing")]),
        "ink-word-3",
    );
    db.update_ink_recognized_text("ink-word-3", "mergesort")
        .unwrap();
    db.trash_page(page).unwrap();
    assert!(db.search("mergesort", None).unwrap().is_empty());
}

#[test]
fn backlink_appears_after_save_and_disappears_when_link_removed() {
    let temp = TempDirGuard::new("backlink");
    let (mut db, sec) = open_db(&temp);
    let page_a = new_page(&mut db, &sec, "Page A");
    let page_b = new_page(&mut db, &sec, "Page B");
    assert!(db.list_backlinks(&page_b).unwrap().is_empty());

    save_doc(&mut db, &page_a, doc_of(vec![linking_paragraph(&page_b)]));
    let backlinks = db.list_backlinks(&page_b).unwrap();
    assert_eq!(backlinks.len(), 1);
    assert_eq!(backlinks[0].page_id, page_a);
    assert_eq!(backlinks[0].title, "Page A");
    assert_eq!(backlinks[0].notebook_name, "Notebook");
    assert_eq!(backlinks[0].section_name, "Section");
    assert!(db.list_backlinks(&page_a).unwrap().is_empty());

    save_doc(&mut db, &page_a, doc_of(vec![paragraph("no link now")]));
    assert!(db.list_backlinks(&page_b).unwrap().is_empty());
}

#[test]
fn backlink_returns_after_restore_version_with_link() {
    let temp = TempDirGuard::new("backlinkrestore");
    let (mut db, sec) = open_db(&temp);
    let page_a = new_page(&mut db, &sec, "Page A");
    let page_b = new_page(&mut db, &sec, "Page B");

    save_doc(&mut db, &page_a, doc_of(vec![linking_paragraph(&page_b)]));
    let version_id = db
        .checkpoint(page_a.clone(), Some("with-link".to_owned()))
        .unwrap();

    save_doc(&mut db, &page_a, doc_of(vec![paragraph("link removed")]));
    assert!(db.list_backlinks(&page_b).unwrap().is_empty());

    db.restore_version(version_id).unwrap();
    let backlinks = db.list_backlinks(&page_b).unwrap();
    assert_eq!(backlinks.len(), 1);
    assert_eq!(backlinks[0].page_id, page_a);
}

#[test]
fn restore_version_reindexes_search_text() {
    let temp = TempDirGuard::new("restorefts");
    let (mut db, sec) = open_db(&temp);
    let page = new_page(&mut db, &sec, "Plain");
    save_doc(&mut db, &page, doc_of(vec![paragraph("original zebra")]));
    let version_id = db.checkpoint(page.clone(), None).unwrap();
    save_doc(&mut db, &page, doc_of(vec![paragraph("replaced giraffe")]));
    assert!(hit_field(&db, "zebra", &page).is_none());

    db.restore_version(version_id).unwrap();
    assert_eq!(hit_field(&db, "zebra", &page), Some(SearchMatchField::Body));
    assert!(hit_field(&db, "giraffe", &page).is_none());
}

#[test]
fn backlinks_exclude_trashed_source_pages() {
    let temp = TempDirGuard::new("backlinktrash");
    let (mut db, sec) = open_db(&temp);
    let page_a = new_page(&mut db, &sec, "Page A");
    let page_b = new_page(&mut db, &sec, "Page B");
    save_doc(&mut db, &page_a, doc_of(vec![linking_paragraph(&page_b)]));
    db.trash_page(page_a).unwrap();
    assert!(db.list_backlinks(&page_b).unwrap().is_empty());
}

fn strokes_from_fixture(fixture: &FixtureLine) -> Vec<Stroke> {
    fixture
        .strokes
        .iter()
        .map(|raw| Stroke {
            points: raw
                .iter()
                .map(|p| Point {
                    x: p[0],
                    y: p[1],
                    t: p[2],
                })
                .collect(),
        })
        .collect()
}

#[test]
fn recognition_spike() {
    if std::env::var_os("CI").is_some() {
        println!(
            "recognition_spike skipped on CI runners without a live WinRT handwriting recognizer"
        );
        return;
    }
    let (available, msg) = check_recognition_availability();
    println!("WinRT availability: available={available}, message={msg:?}");

    let raw_json = include_str!("../../crates/ink-core/fixtures/synthetic/line-01.json");
    let fixture: FixtureLine = serde_json::from_str(raw_json).unwrap();
    let raw_strokes = strokes_from_fixture(&fixture);

    let outcome_raw = recognize_strokes(&raw_strokes);
    println!(
        "WinRT spike raw fixture ('{}'): {:?}",
        fixture.text, outcome_raw
    );

    let cal = Calibration {
        x_height: 20.0,
        slant_deg: 0.0,
        word_gap: 12.0,
        samples: 0,
    };
    let params = LayoutParams {
        rule_spacing: 28.0,
        level: SizeLevel::Body,
        stroke_width: 2.0,
        slant_correction: false,
    };
    let commit = normalize_line(&raw_strokes, &cal, &params);
    if let CommitResult::Words(words) = commit {
        if let Some(first_word) = words.first() {
            let outcome_norm = recognize_strokes(&first_word.strokes);
            println!("WinRT spike normalized first word: {:?}", outcome_norm);
        }
    }

    match outcome_raw {
        RecognitionOutcome::Recognized(text) => {
            assert!(!text.trim().is_empty());
        }
        RecognitionOutcome::Unavailable(reason) => {
            println!("WinRT spike unavailable on runner: {reason}");
        }
        RecognitionOutcome::Empty => {
            panic!("expected Recognized or Unavailable from live synthetic handwriting strokes, got Empty");
        }
    }
}
