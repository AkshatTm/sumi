use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    Notebook,
    Section,
    Page,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSummary {
    pub id: String,
    pub section_id: String,
    pub title: String,
    pub sort_key: String,
    pub template: Option<String>,
    pub rev: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionNode {
    pub id: String,
    pub notebook_id: String,
    pub name: String,
    pub sort_key: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub pages: Vec<PageSummary>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookNode {
    pub id: String,
    pub name: String,
    pub sort_key: String,
    pub default_code_lang: String,
    pub rule_spacing: f64,
    pub created_at: i64,
    pub updated_at: i64,
    pub sections: Vec<SectionNode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedPageSummary {
    pub id: String,
    pub section_id: String,
    pub title: String,
    pub deleted_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeResponse {
    pub notebooks: Vec<NotebookNode>,
    pub trash: Vec<TrashedPageSummary>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InkWordRecord {
    pub id: String,
    pub page_id: String,
    pub size_level: i64,
    pub color: i64,
    pub width: f64,
    pub height: f64,
    pub baseline: f64,
    pub strokes: Vec<u8>,
    pub raw_strokes: Vec<u8>,
    pub recognized_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SketchRecord {
    pub id: String,
    pub page_id: String,
    pub anchor_block: String,
    pub height_lines: i64,
    pub strokes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadingRecord {
    pub block_id: String,
    pub level: i64,
    pub text: Option<String>,
    pub position: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageData {
    pub id: String,
    pub section_id: String,
    pub title: String,
    pub sort_key: String,
    pub template: Option<String>,
    pub doc_json: String,
    pub rev: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub ink_words: Vec<InkWordRecord>,
    pub sketches: Vec<SketchRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePagePayload {
    pub id: String,
    pub base_rev: i64,
    #[serde(default)]
    pub title: Option<String>,
    pub doc_json: String,
    pub ink_upserts: Vec<InkWordRecord>,
    pub ink_deletes: Vec<String>,
    pub sketch_upserts: Vec<SketchRecord>,
    pub sketch_deletes: Vec<String>,
    pub headings: Vec<HeadingRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageVersionSummary {
    pub id: i64,
    pub page_id: String,
    pub rev: i64,
    pub label: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageVersionSnapshot {
    pub id: i64,
    pub page_id: String,
    pub rev: i64,
    pub label: Option<String>,
    pub created_at: i64,
    pub title: String,
    pub doc_json: String,
    pub ink_word_count: usize,
    pub sketch_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbStatus {
    pub db_path: String,
    pub integrity_ok: bool,
    pub last_backup_path: Option<String>,
    pub last_backup_at: Option<i64>,
    pub backup_count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSnapshot {
    pub doc_json: String,
    pub ink_words: Vec<InkWordRecord>,
    pub sketches: Vec<SketchRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateRecord {
    pub id: String,
    pub name: String,
    pub doc_json: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SearchMatchField {
    Title,
    Body,
    Code,
    Ink,
    Callout,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub page_id: String,
    pub title: String,
    pub notebook_name: String,
    pub section_name: String,
    pub snippet: String,
    pub block_id: Option<String>,
    pub matched_field: SearchMatchField,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkSummary {
    pub page_id: String,
    pub title: String,
    pub notebook_name: String,
    pub section_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecognitionStatus {
    pub available: bool,
    pub pending_count: usize,
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingInkWord {
    pub id: String,
    pub page_id: String,
    pub strokes: Vec<u8>,
}
