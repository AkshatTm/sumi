use std::path::{Path, PathBuf};

use ink_core::codec::encode_strokes;
use ink_core::{Point, Stroke};
use serde_json::{json, Value};
use sumi_lib::db::models::{InkWordRecord, SavePagePayload, SketchRecord};
use sumi_lib::db::Database;
use sumi_lib::error::BackendError;
use sumi_lib::export::{
    build_notebook_html, build_page_html, export_notebook_markdown, export_page_html,
    export_page_markdown, notebook_pdf_target_path,
};

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sumi-p6-{prefix}-{}-{}",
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

fn block_id() -> String {
    ulid::Ulid::new().to_string()
}

fn paragraph(level: i64, text: &str) -> Value {
    json!({
        "type": "paragraph",
        "attrs": {"id": block_id(), "level": level},
        "content": [{"type": "text", "text": text}]
    })
}

fn sample_stroke_blob() -> Vec<u8> {
    let points = (0..12)
        .map(|index| Point {
            x: index as f32 * 2.0,
            y: (index as f32 * 0.7).sin() * 4.0 + 6.0,
            t: index as f32,
        })
        .collect();
    encode_strokes(&[Stroke { points }])
}

fn ink_word_record(page_id: &str, word_id: &str) -> InkWordRecord {
    let bytes = sample_stroke_blob();
    InkWordRecord {
        id: word_id.to_owned(),
        page_id: page_id.to_owned(),
        size_level: 1,
        color: 1,
        width: 30.0,
        height: 14.0,
        baseline: 10.0,
        strokes: bytes.clone(),
        raw_strokes: bytes,
        recognized_text: None,
    }
}

fn save(
    db: &mut Database,
    page_id: &str,
    doc: Value,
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

struct Seeded {
    notebook_id: String,
    array_page: String,
}

fn seed_dsa(db: &mut Database) -> Seeded {
    let notebook_id = db.create_notebook("DSA".to_owned(), None).unwrap();
    let arrays = db
        .create_section(notebook_id.clone(), "Arrays".to_owned(), None)
        .unwrap();
    let trees = db
        .create_section(notebook_id.clone(), "Trees".to_owned(), None)
        .unwrap();
    let array_page = db
        .create_page(arrays.clone(), "Two Sum".to_owned(), None, None)
        .unwrap();
    let tree_page = db
        .create_page(trees, "Binary Search / Trees".to_owned(), None, None)
        .unwrap();
    let sibling_page = db
        .create_page(arrays, "Sliding Window".to_owned(), None, None)
        .unwrap();

    let word_id = block_id();
    let sketch_id = block_id();
    let array_doc = json!({
        "type": "doc",
        "content": [
            paragraph(3, "Two Sum"),
            paragraph(2, "Approach"),
            {
                "type": "paragraph",
                "attrs": {"id": block_id(), "level": 1},
                "content": [
                    {"type": "text", "text": "Use a "},
                    {"type": "text", "text": "hash map", "marks": [{"type": "bold"}]},
                    {"type": "text", "text": " and see "},
                    {"type": "text", "text": "Sliding Window", "marks": [{
                        "type": "pageLink",
                        "attrs": {"href": format!("sumi://page/{sibling_page}"), "pageId": sibling_page}
                    }]},
                    {"type": "text", "text": " or "},
                    {"type": "text", "text": "Trees", "marks": [{
                        "type": "pageLink",
                        "attrs": {"href": format!("sumi://page/{tree_page}"), "pageId": tree_page}
                    }]},
                    {"type": "text", "text": " "},
                    {"type": "inkWord", "attrs": {"id": word_id, "level": 1, "color": 1, "w": 30, "h": 14, "baseline": 10}}
                ]
            },
            {
                "type": "codeBlock",
                "attrs": {"id": block_id(), "language": "cpp"},
                "content": [{"type": "text", "text": "int x = 1;\nreturn x < 2;"}]
            },
            {
                "type": "callout",
                "attrs": {"id": block_id(), "kind": "complexity"},
                "content": [paragraph(1, "O(n) time, O(n) space")]
            },
            {
                "type": "toggle",
                "attrs": {"id": block_id(), "summary": "Edge cases", "open": true},
                "content": [paragraph(1, "empty array")]
            },
            {"type": "divider", "attrs": {"id": block_id()}},
            {"type": "sketch", "attrs": {"id": sketch_id, "heightLines": 4}}
        ]
    });
    let sketch = SketchRecord {
        id: sketch_id.clone(),
        page_id: array_page.clone(),
        anchor_block: sketch_id,
        height_lines: 4,
        strokes: sample_stroke_blob(),
    };
    save(
        db,
        &array_page,
        array_doc,
        vec![ink_word_record(&array_page, &word_id)],
        vec![sketch],
    );
    save(
        db,
        &tree_page,
        json!({"type": "doc", "content": [paragraph(1, "Tree notes")]}),
        vec![],
        vec![],
    );
    save(
        db,
        &sibling_page,
        json!({"type": "doc", "content": [paragraph(1, "Window notes")]}),
        vec![],
        vec![],
    );
    Seeded {
        notebook_id,
        array_page,
    }
}

fn svg_files(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "svg"))
        .collect()
}

fn assert_valid_svg(path: &Path) {
    let svg = std::fs::read_to_string(path).unwrap();
    assert!(svg.starts_with("<svg"), "{}", path.display());
    assert!(svg.contains("viewBox=\""));
    assert!(svg.contains("<path d=\"M"));
    assert!(svg.ends_with("</svg>"));
    assert_eq!(svg.matches('<').count(), svg.matches('>').count());
}

#[test]
fn notebook_export_writes_markdown_tree_with_assets() {
    let temp = TempDirGuard::new("notebook");
    let mut db = Database::open(&temp.db_path()).unwrap();
    let seeded = seed_dsa(&mut db);

    let root = export_notebook_markdown(&db, &seeded.notebook_id, temp.out_dir().to_str().unwrap())
        .unwrap();

    assert_eq!(root, temp.out_dir().join("DSA"));
    let two_sum = std::fs::read_to_string(root.join("Arrays").join("Two Sum.md")).unwrap();
    assert!(two_sum.contains("# Two Sum"));
    assert!(two_sum.contains("## Approach"));
    assert!(two_sum.contains("**hash map**"));
    assert!(two_sum.contains("[Sliding Window](Sliding%20Window.md)"));
    assert!(two_sum.contains("[Trees](../Trees/Binary%20Search%20_%20Trees.md)"));
    assert!(two_sum.contains("```cpp\nint x = 1;\nreturn x < 2;\n```"));
    assert!(two_sum.contains("> **Complexity:** O(n) time, O(n) space"));
    assert!(two_sum.contains("<details>\n<summary>Edge cases</summary>"));
    assert!(two_sum.contains("empty array\n</details>"));
    assert!(two_sum.contains("\n---\n"));
    assert!(two_sum.contains("![](assets/"));

    assert!(root
        .join("Trees")
        .join("Binary Search _ Trees.md")
        .is_file());
    assert!(root.join("Arrays").join("Sliding Window.md").is_file());

    let assets = svg_files(&root.join("Arrays").join("assets"));
    assert_eq!(assets.len(), 2);
    for asset in &assets {
        assert_valid_svg(asset);
        let name = asset.file_name().unwrap().to_str().unwrap();
        assert!(two_sum.contains(&format!("![](assets/{name})")));
    }
}

#[test]
fn page_export_flattens_links_to_plain_text() {
    let temp = TempDirGuard::new("page");
    let mut db = Database::open(&temp.db_path()).unwrap();
    let seeded = seed_dsa(&mut db);

    let path =
        export_page_markdown(&db, &seeded.array_page, temp.out_dir().to_str().unwrap()).unwrap();

    assert_eq!(path, temp.out_dir().join("Two Sum.md"));
    let markdown = std::fs::read_to_string(&path).unwrap();
    assert!(markdown.contains("see Sliding Window or Trees"));
    assert!(!markdown.contains("sumi://"));
    assert_eq!(svg_files(&temp.out_dir().join("assets")).len(), 2);
}

#[test]
fn html_export_inlines_svg_and_styles() {
    let temp = TempDirGuard::new("html");
    let mut db = Database::open(&temp.db_path()).unwrap();
    let seeded = seed_dsa(&mut db);

    let page = db.get_page(seeded.array_page.clone()).unwrap();
    let html = build_page_html(&page).unwrap();
    assert!(html.starts_with("<!DOCTYPE html>"));
    assert!(html.contains("<h1>Two Sum</h1>"));
    assert!(html
        .contains("<pre><code class=\"language-cpp\">int x = 1;\nreturn x &lt; 2;</code></pre>"));
    assert!(html.contains("callout-complexity"));
    assert_eq!(html.matches("<svg ").count(), 2);
    assert!(!html.contains("https://"));

    let written =
        export_page_html(&db, &seeded.array_page, temp.out_dir().to_str().unwrap()).unwrap();
    assert_eq!(written, temp.out_dir().join("Two Sum.html"));
    assert!(written.is_file());
}

#[test]
fn export_rejects_empty_destination() {
    let temp = TempDirGuard::new("empty");
    let mut db = Database::open(&temp.db_path()).unwrap();
    let seeded = seed_dsa(&mut db);
    assert!(export_page_markdown(&db, &seeded.array_page, "  ").is_err());
    assert!(export_notebook_markdown(&db, "missing", "somewhere").is_err());
}

#[test]
fn notebook_html_includes_sections_pages_ink_images_and_page_breaks() {
    let temp = TempDirGuard::new("notebook-html");
    let mut db = Database::open(&temp.db_path()).unwrap();
    let seeded = seed_dsa(&mut db);

    let png_bytes = vec![137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1];
    let image_id = db
        .save_image(
            seeded.array_page.clone(),
            "image/png".to_owned(),
            4,
            4,
            png_bytes,
        )
        .unwrap();
    let page = db.get_page(seeded.array_page.clone()).unwrap();
    let mut doc: Value = serde_json::from_str(&page.doc_json).unwrap();
    doc["content"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type": "image", "attrs": {"imageId": image_id, "width": 120}}));
    save(&mut db, &seeded.array_page, doc, vec![], vec![]);

    let html = build_notebook_html(&db, &seeded.notebook_id).unwrap();
    assert!(html.starts_with("<!DOCTYPE html>"));
    assert!(html.contains("<title>DSA</title>"));
    assert!(html.contains("<h1>DSA</h1>"));
    assert!(html.contains(
        "@media print { .notebook-page + .notebook-page { break-before: page; page-break-before: always; } }"
    ));
    assert!(html.contains("data-section=\"Arrays\""));
    assert!(html.contains("data-section=\"Trees\""));
    assert!(html.contains("<div class=\"notebook-section-label\">Arrays</div>"));
    assert!(html.contains("<div class=\"notebook-section-label\">Trees</div>"));
    assert!(html.contains("<h2>Two Sum</h2>"));
    assert!(html.contains("<h2>Sliding Window</h2>"));
    assert!(html.contains("<h2>Binary Search / Trees</h2>"));
    assert!(html.contains("Tree notes"));
    assert!(html.contains("Window notes"));
    assert_eq!(html.matches("<svg ").count(), 2);
    assert!(html.contains("data:image/png;base64,"));

    assert!(matches!(
        build_notebook_html(&db, "missing-notebook"),
        Err(BackendError::NotFound(_))
    ));
}

#[test]
fn notebook_pdf_target_path_creates_dest_and_rejects_missing_notebook() {
    let temp = TempDirGuard::new("notebook-pdf-path");
    let db = Database::open(&temp.db_path()).unwrap();
    let notebook_id = db
        .create_notebook("Systems / Notes".to_owned(), None)
        .unwrap();

    let dest = temp.out_dir().join("nested");
    let target = notebook_pdf_target_path(&db, &notebook_id, dest.to_str().unwrap()).unwrap();
    assert_eq!(target, dest.join("Systems _ Notes.pdf"));
    assert!(dest.is_dir());

    assert!(matches!(
        notebook_pdf_target_path(&db, "missing-notebook", dest.to_str().unwrap()),
        Err(BackendError::NotFound(_))
    ));
    assert!(matches!(
        notebook_pdf_target_path(&db, &notebook_id, "   "),
        Err(BackendError::InvalidInput(_))
    ));
}
