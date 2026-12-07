use std::collections::HashMap;

use ink_core::codec::{compress_blob, decompress_blob};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde_json::Value;
use ulid::Ulid;

use crate::db::models::{
    HeadingRecord, InkWordRecord, NodeKind, NotebookNode, PageData, PageSnapshot, PageSummary,
    PageVersionSummary, SavePagePayload, SectionNode, SketchRecord, TemplateRecord,
    TrashedPageSummary, TreeResponse,
};
use crate::db::time::{now_unix_ms, MS_PER_DAY};
use crate::db::Database;
use crate::error::BackendError;

const BASE_62_DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE_52_DIGITS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const MAX_UNLABELLED_VERSIONS: i64 = 50;
const TRASH_RETENTION_MS: i64 = 30 * MS_PER_DAY;
const MIN_RULE_SPACING: f64 = 16.0;
const MAX_RULE_SPACING: f64 = 64.0;

fn integer_length(head: u8) -> Option<usize> {
    let idx = BASE_52_DIGITS.iter().position(|&b| b == head)?;
    let half = BASE_52_DIGITS.len() / 2;
    if idx < half {
        Some(half - idx + 1)
    } else {
        Some(idx - half + 2)
    }
}

fn increment_fractional_key(last: &str) -> Option<String> {
    let bytes = last.as_bytes();
    let head = *bytes.first()?;
    let int_len = integer_length(head)?;
    if bytes.len() < int_len {
        return None;
    }
    let int_part = &bytes[..int_len];
    let zero = BASE_62_DIGITS[0];
    for idx in (1..int_len).rev() {
        let pos = BASE_62_DIGITS.iter().position(|&b| b == int_part[idx])?;
        if pos + 1 < BASE_62_DIGITS.len() {
            let mut out = Vec::with_capacity(int_len);
            out.extend_from_slice(&int_part[..idx]);
            out.push(BASE_62_DIGITS[pos + 1]);
            out.resize(int_len, zero);
            return String::from_utf8(out).ok();
        }
    }
    let head_idx = BASE_52_DIGITS.iter().position(|&b| b == head)?;
    if head_idx + 1 >= BASE_52_DIGITS.len() {
        return None;
    }
    let next_head = BASE_52_DIGITS[head_idx + 1];
    let next_len = integer_length(next_head)?;
    let mut out = Vec::with_capacity(next_len);
    out.push(next_head);
    out.resize(next_len, zero);
    String::from_utf8(out).ok()
}

fn next_sort_key(last_key: Option<&str>) -> String {
    let Some(last) = last_key else {
        return "a0".to_owned();
    };
    if let Some(next) = increment_fractional_key(last) {
        return next;
    }
    format!("{last}V")
}

fn blank_doc_json() -> String {
    let block_id = Ulid::new().to_string();
    format!(
        r#"{{"type":"doc","content":[{{"type":"paragraph","attrs":{{"id":"{block_id}","level":1}}}}]}}"#
    )
}

fn rewrite_block_ids(value: &mut Value) {
    match value {
        Value::Object(map) => {
            if let Some(Value::Object(attrs)) = map.get_mut("attrs") {
                if attrs.contains_key("id") {
                    attrs.insert("id".to_owned(), Value::String(Ulid::new().to_string()));
                }
            }
            for child in map.values_mut() {
                rewrite_block_ids(child);
            }
        }
        Value::Array(items) => {
            for item in items {
                rewrite_block_ids(item);
            }
        }
        _ => {}
    }
}

fn collect_node_text(node: &Value, out: &mut String) {
    let Some(obj) = node.as_object() else {
        return;
    };
    if obj.get("type").and_then(Value::as_str) == Some("text") {
        if let Some(text) = obj.get("text").and_then(Value::as_str) {
            out.push_str(text);
        }
        return;
    }
    if let Some(children) = obj.get("content").and_then(Value::as_array) {
        for child in children {
            collect_node_text(child, out);
        }
    }
}

fn collect_headings(node: &Value, headings: &mut Vec<HeadingRecord>) {
    let Some(obj) = node.as_object() else {
        return;
    };
    if obj.get("type").and_then(Value::as_str) == Some("paragraph") {
        if let Some(attrs) = obj.get("attrs").and_then(Value::as_object) {
            let toc_level = match attrs.get("level").and_then(Value::as_i64) {
                Some(3) => Some(1),
                Some(2) => Some(2),
                _ => None,
            };
            if let Some(level) = toc_level {
                if let Some(block_id) = attrs.get("id").and_then(Value::as_str) {
                    let mut text = String::new();
                    if let Some(children) = obj.get("content").and_then(Value::as_array) {
                        for child in children {
                            collect_node_text(child, &mut text);
                        }
                    }
                    let position = headings.len() as i64;
                    headings.push(HeadingRecord {
                        block_id: block_id.to_owned(),
                        level,
                        text: (!text.is_empty()).then_some(text),
                        position,
                    });
                }
            }
        }
    }
    if let Some(children) = obj.get("content").and_then(Value::as_array) {
        for child in children {
            collect_headings(child, headings);
        }
    }
}

fn instantiate_template_doc(doc_json: &str) -> Result<(String, Vec<HeadingRecord>), BackendError> {
    let mut parsed: Value = serde_json::from_str(doc_json)?;
    rewrite_block_ids(&mut parsed);
    let mut headings = Vec::new();
    collect_headings(&parsed, &mut headings);
    let serialized = serde_json::to_string(&parsed)?;
    Ok((serialized, headings))
}

fn fetch_ink_words(
    conn: &rusqlite::Connection,
    page_id: &str,
) -> Result<Vec<InkWordRecord>, BackendError> {
    let mut stmt = conn.prepare(
        "SELECT id, page_id, size_level, color, width, height, baseline, strokes, raw_strokes, recognized_text
         FROM ink_words
         WHERE page_id = ?1
         ORDER BY id ASC",
    )?;
    let rows = stmt.query_map([page_id], |row| {
        Ok(InkWordRecord {
            id: row.get(0)?,
            page_id: row.get(1)?,
            size_level: row.get(2)?,
            color: row.get(3)?,
            width: row.get(4)?,
            height: row.get(5)?,
            baseline: row.get(6)?,
            strokes: row.get(7)?,
            raw_strokes: row.get(8)?,
            recognized_text: row.get(9)?,
        })
    })?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn fetch_sketches(
    conn: &rusqlite::Connection,
    page_id: &str,
) -> Result<Vec<SketchRecord>, BackendError> {
    let mut stmt = conn.prepare(
        "SELECT id, page_id, anchor_block, height_lines, strokes
         FROM sketches
         WHERE page_id = ?1
         ORDER BY id ASC",
    )?;
    let rows = stmt.query_map([page_id], |row| {
        Ok(SketchRecord {
            id: row.get(0)?,
            page_id: row.get(1)?,
            anchor_block: row.get(2)?,
            height_lines: row.get(3)?,
            strokes: row.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn upsert_ink_word(
    tx: &rusqlite::Transaction<'_>,
    page_id: &str,
    word: &InkWordRecord,
) -> Result<(), BackendError> {
    if !word.page_id.is_empty() && word.page_id != page_id {
        return Err(BackendError::InvalidInput(format!(
            "ink word {} belongs to page {}, expected {}",
            word.id, word.page_id, page_id
        )));
    }
    tx.execute(
        "INSERT INTO ink_words (id, page_id, size_level, color, width, height, baseline, strokes, raw_strokes, recognized_text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
           page_id = excluded.page_id,
           size_level = excluded.size_level,
           color = excluded.color,
           width = excluded.width,
           height = excluded.height,
           baseline = excluded.baseline,
           strokes = excluded.strokes,
           raw_strokes = excluded.raw_strokes,
           recognized_text = excluded.recognized_text",
        params![
            word.id,
            page_id,
            word.size_level,
            word.color,
            word.width,
            word.height,
            word.baseline,
            word.strokes,
            word.raw_strokes,
            word.recognized_text,
        ],
    )?;
    Ok(())
}

fn upsert_sketch(
    tx: &rusqlite::Transaction<'_>,
    page_id: &str,
    sketch: &SketchRecord,
) -> Result<(), BackendError> {
    if !sketch.page_id.is_empty() && sketch.page_id != page_id {
        return Err(BackendError::InvalidInput(format!(
            "sketch {} belongs to page {}, expected {}",
            sketch.id, sketch.page_id, page_id
        )));
    }
    tx.execute(
        "INSERT INTO sketches (id, page_id, anchor_block, height_lines, strokes)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           page_id = excluded.page_id,
           anchor_block = excluded.anchor_block,
           height_lines = excluded.height_lines,
           strokes = excluded.strokes",
        params![
            sketch.id,
            page_id,
            sketch.anchor_block,
            sketch.height_lines,
            sketch.strokes,
        ],
    )?;
    Ok(())
}

impl Database {
    pub fn list_tree(&self) -> Result<TreeResponse, BackendError> {
        let mut notebooks = Vec::new();
        let mut notebook_index = HashMap::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT id, name, sort_key, default_code_lang, rule_spacing, created_at, updated_at
                 FROM notebooks
                 ORDER BY sort_key ASC, created_at ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(NotebookNode {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    sort_key: row.get(2)?,
                    default_code_lang: row.get(3)?,
                    rule_spacing: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    sections: Vec::new(),
                })
            })?;
            for item in rows {
                let nb = item?;
                notebook_index.insert(nb.id.clone(), notebooks.len());
                notebooks.push(nb);
            }
        }

        let mut section_index: HashMap<String, (usize, usize)> = HashMap::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT id, notebook_id, name, sort_key, created_at, updated_at
                 FROM sections
                 ORDER BY notebook_id ASC, sort_key ASC, created_at ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(SectionNode {
                    id: row.get(0)?,
                    notebook_id: row.get(1)?,
                    name: row.get(2)?,
                    sort_key: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    pages: Vec::new(),
                })
            })?;
            for item in rows {
                let sec = item?;
                if let Some(&nb_idx) = notebook_index.get(&sec.notebook_id) {
                    let sec_idx = notebooks[nb_idx].sections.len();
                    section_index.insert(sec.id.clone(), (nb_idx, sec_idx));
                    notebooks[nb_idx].sections.push(sec);
                }
            }
        }

        {
            let mut stmt = self.conn.prepare(
                "SELECT id, section_id, title, sort_key, template, rev, created_at, updated_at
                 FROM pages
                 WHERE deleted_at IS NULL
                 ORDER BY section_id ASC, sort_key ASC, created_at ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(PageSummary {
                    id: row.get(0)?,
                    section_id: row.get(1)?,
                    title: row.get(2)?,
                    sort_key: row.get(3)?,
                    template: row.get(4)?,
                    rev: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            })?;
            for item in rows {
                let page = item?;
                if let Some(&(nb_idx, sec_idx)) = section_index.get(&page.section_id) {
                    notebooks[nb_idx].sections[sec_idx].pages.push(page);
                }
            }
        }

        let mut trash = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT id, section_id, title, deleted_at, updated_at
                 FROM pages
                 WHERE deleted_at IS NOT NULL
                 ORDER BY deleted_at DESC, updated_at DESC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(TrashedPageSummary {
                    id: row.get(0)?,
                    section_id: row.get(1)?,
                    title: row.get(2)?,
                    deleted_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })?;
            for item in rows {
                trash.push(item?);
            }
        }

        Ok(TreeResponse { notebooks, trash })
    }

    pub fn create_notebook(
        &self,
        name: String,
        sort_key: Option<String>,
    ) -> Result<String, BackendError> {
        let id = Ulid::new().to_string();
        let resolved_sort_key = match sort_key.filter(|s| !s.is_empty()) {
            Some(key) => key,
            None => {
                let last_key: Option<String> = self
                    .conn
                    .query_row(
                        "SELECT sort_key FROM notebooks ORDER BY sort_key DESC LIMIT 1",
                        [],
                        |row| row.get(0),
                    )
                    .optional()?;
                next_sort_key(last_key.as_deref())
            }
        };
        let now = now_unix_ms();
        self.conn.execute(
            "INSERT INTO notebooks (id, name, sort_key, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)",
            params![id, name, resolved_sort_key, now],
        )?;
        Ok(id)
    }

    pub fn create_section(
        &self,
        notebook_id: String,
        name: String,
        sort_key: Option<String>,
    ) -> Result<String, BackendError> {
        let exists: Option<i64> = self
            .conn
            .query_row(
                "SELECT 1 FROM notebooks WHERE id = ?1",
                [&notebook_id],
                |row| row.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Err(BackendError::NotFound(format!("notebook {notebook_id}")));
        }
        let id = Ulid::new().to_string();
        let resolved_sort_key = match sort_key.filter(|s| !s.is_empty()) {
            Some(key) => key,
            None => {
                let last_key: Option<String> = self
                    .conn
                    .query_row(
                        "SELECT sort_key FROM sections WHERE notebook_id = ?1 ORDER BY sort_key DESC LIMIT 1",
                        [&notebook_id],
                        |row| row.get(0),
                    )
                    .optional()?;
                next_sort_key(last_key.as_deref())
            }
        };
        let now = now_unix_ms();
        self.conn.execute(
            "INSERT INTO sections (id, notebook_id, name, sort_key, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![id, notebook_id, name, resolved_sort_key, now],
        )?;
        Ok(id)
    }

    pub fn create_page(
        &mut self,
        section_id: String,
        title: String,
        template: Option<String>,
        sort_key: Option<String>,
    ) -> Result<String, BackendError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let exists: Option<i64> = tx
            .query_row(
                "SELECT 1 FROM sections WHERE id = ?1",
                [&section_id],
                |row| row.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Err(BackendError::NotFound(format!("section {section_id}")));
        }

        let (resolved_template, doc_json, headings) = match template {
            Some(tpl_id) => {
                let tpl_doc: Option<String> = tx
                    .query_row(
                        "SELECT doc_json FROM templates WHERE id = ?1",
                        [&tpl_id],
                        |row| row.get(0),
                    )
                    .optional()?;
                match tpl_doc {
                    Some(doc) => {
                        let (instantiated, headings) = instantiate_template_doc(&doc)?;
                        (Some(tpl_id), instantiated, headings)
                    }
                    None => (None, blank_doc_json(), Vec::new()),
                }
            }
            None => (None, blank_doc_json(), Vec::new()),
        };

        let id = Ulid::new().to_string();
        let resolved_sort_key = match sort_key.filter(|s| !s.is_empty()) {
            Some(key) => key,
            None => {
                let last_key: Option<String> = tx
                    .query_row(
                        "SELECT sort_key FROM pages WHERE section_id = ?1 AND deleted_at IS NULL ORDER BY sort_key DESC LIMIT 1",
                        [&section_id],
                        |row| row.get(0),
                    )
                    .optional()?;
                next_sort_key(last_key.as_deref())
            }
        };
        let now = now_unix_ms();
        tx.execute(
            "INSERT INTO pages (id, section_id, title, sort_key, template, doc_json, rev, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?7, NULL)",
            params![id, section_id, title, resolved_sort_key, resolved_template, doc_json, now],
        )?;
        for heading in &headings {
            tx.execute(
                "INSERT INTO headings (page_id, block_id, level, text, position)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    id,
                    heading.block_id,
                    heading.level,
                    heading.text,
                    heading.position
                ],
            )?;
        }
        tx.commit()?;
        Ok(id)
    }

    pub fn rename_node(
        &self,
        kind: NodeKind,
        id: String,
        name: String,
    ) -> Result<(), BackendError> {
        let now = now_unix_ms();
        let affected = match kind {
            NodeKind::Notebook => self.conn.execute(
                "UPDATE notebooks SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![name, now, id],
            )?,
            NodeKind::Section => self.conn.execute(
                "UPDATE sections SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![name, now, id],
            )?,
            NodeKind::Page => self.conn.execute(
                "UPDATE pages SET title = ?1, updated_at = ?2 WHERE id = ?3",
                params![name, now, id],
            )?,
        };
        if affected == 0 {
            return Err(BackendError::NotFound(format!("{kind:?} {id}")));
        }
        Ok(())
    }

    pub fn move_node(
        &self,
        kind: NodeKind,
        id: String,
        new_parent_id: Option<String>,
        sort_key: String,
    ) -> Result<(), BackendError> {
        if sort_key.is_empty() {
            return Err(BackendError::InvalidInput(
                "sort_key cannot be empty".to_owned(),
            ));
        }
        let now = now_unix_ms();
        let affected = match kind {
            NodeKind::Notebook => {
                if new_parent_id.is_some() {
                    return Err(BackendError::InvalidInput(
                        "notebooks cannot have a parent node".to_owned(),
                    ));
                }
                self.conn.execute(
                    "UPDATE notebooks SET sort_key = ?1, updated_at = ?2 WHERE id = ?3",
                    params![sort_key, now, id],
                )?
            }
            NodeKind::Section => match new_parent_id {
                Some(nb_id) => {
                    let exists: Option<i64> = self
                        .conn
                        .query_row("SELECT 1 FROM notebooks WHERE id = ?1", [&nb_id], |row| {
                            row.get(0)
                        })
                        .optional()?;
                    if exists.is_none() {
                        return Err(BackendError::NotFound(format!("notebook {nb_id}")));
                    }
                    self.conn.execute(
                        "UPDATE sections SET notebook_id = ?1, sort_key = ?2, updated_at = ?3 WHERE id = ?4",
                        params![nb_id, sort_key, now, id],
                    )?
                }
                None => self.conn.execute(
                    "UPDATE sections SET sort_key = ?1, updated_at = ?2 WHERE id = ?3",
                    params![sort_key, now, id],
                )?,
            },
            NodeKind::Page => match new_parent_id {
                Some(sec_id) => {
                    let exists: Option<i64> = self
                        .conn
                        .query_row("SELECT 1 FROM sections WHERE id = ?1", [&sec_id], |row| {
                            row.get(0)
                        })
                        .optional()?;
                    if exists.is_none() {
                        return Err(BackendError::NotFound(format!("section {sec_id}")));
                    }
                    self.conn.execute(
                        "UPDATE pages SET section_id = ?1, sort_key = ?2, updated_at = ?3 WHERE id = ?4",
                        params![sec_id, sort_key, now, id],
                    )?
                }
                None => self.conn.execute(
                    "UPDATE pages SET sort_key = ?1, updated_at = ?2 WHERE id = ?3",
                    params![sort_key, now, id],
                )?,
            },
        };
        if affected == 0 {
            return Err(BackendError::NotFound(format!("{kind:?} {id}")));
        }
        Ok(())
    }

    pub fn delete_notebook(&mut self, id: String) -> Result<(), BackendError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "DELETE FROM page_fts WHERE page_id IN (
               SELECT p.id FROM pages p
               JOIN sections s ON p.section_id = s.id
               WHERE s.notebook_id = ?1
             )",
            [&id],
        )?;
        let affected = tx.execute("DELETE FROM notebooks WHERE id = ?1", [&id])?;
        if affected == 0 {
            return Err(BackendError::NotFound(format!("notebook {id}")));
        }
        tx.commit()?;
        Ok(())
    }

    pub fn delete_section(&mut self, id: String) -> Result<(), BackendError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "DELETE FROM page_fts WHERE page_id IN (SELECT id FROM pages WHERE section_id = ?1)",
            [&id],
        )?;
        let affected = tx.execute("DELETE FROM sections WHERE id = ?1", [&id])?;
        if affected == 0 {
            return Err(BackendError::NotFound(format!("section {id}")));
        }
        tx.commit()?;
        Ok(())
    }

    pub fn set_notebook_rule_spacing(
        &self,
        id: String,
        rule_spacing: f64,
    ) -> Result<(), BackendError> {
        if !rule_spacing.is_finite() {
            return Err(BackendError::InvalidInput(
                "rule_spacing must be finite".to_owned(),
            ));
        }
        let clamped = rule_spacing.clamp(MIN_RULE_SPACING, MAX_RULE_SPACING);
        let now = now_unix_ms();
        let affected = self.conn.execute(
            "UPDATE notebooks SET rule_spacing = ?1, updated_at = ?2 WHERE id = ?3",
            params![clamped, now, id],
        )?;
        if affected == 0 {
            return Err(BackendError::NotFound(format!("notebook {id}")));
        }
        Ok(())
    }

    pub fn trash_page(&self, id: String) -> Result<(), BackendError> {
        let now = now_unix_ms();
        let affected = self.conn.execute(
            "UPDATE pages SET deleted_at = COALESCE(deleted_at, ?1), updated_at = ?1 WHERE id = ?2",
            params![now, id],
        )?;
        if affected == 0 {
            return Err(BackendError::NotFound(format!("page {id}")));
        }
        Ok(())
    }

    pub fn restore_page(&self, id: String) -> Result<(), BackendError> {
        let now = now_unix_ms();
        let affected = self.conn.execute(
            "UPDATE pages SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2",
            params![now, id],
        )?;
        if affected == 0 {
            return Err(BackendError::NotFound(format!("page {id}")));
        }
        Ok(())
    }

    pub fn purge_trash(&mut self, id: Option<String>) -> Result<(), BackendError> {
        self.purge_trash_at(id, now_unix_ms())
    }

    pub fn purge_trash_at(&mut self, id: Option<String>, now_ms: i64) -> Result<(), BackendError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        match id {
            Some(page_id) => {
                let deleted_at: Option<Option<i64>> = tx
                    .query_row(
                        "SELECT deleted_at FROM pages WHERE id = ?1",
                        [&page_id],
                        |row| row.get(0),
                    )
                    .optional()?;
                match deleted_at {
                    None => return Err(BackendError::NotFound(format!("page {page_id}"))),
                    Some(None) => {
                        return Err(BackendError::InvalidInput(format!(
                            "page {page_id} is not in trash"
                        )));
                    }
                    Some(Some(_)) => {
                        tx.execute("DELETE FROM page_fts WHERE page_id = ?1", [&page_id])?;
                        tx.execute(
                            "DELETE FROM pages WHERE id = ?1 AND deleted_at IS NOT NULL",
                            [&page_id],
                        )?;
                    }
                }
            }
            None => {
                let cutoff = now_ms.saturating_sub(TRASH_RETENTION_MS);
                tx.execute(
                    "DELETE FROM page_fts WHERE page_id IN (
                       SELECT id FROM pages WHERE deleted_at IS NOT NULL AND deleted_at <= ?1
                     )",
                    [cutoff],
                )?;
                tx.execute(
                    "DELETE FROM pages WHERE deleted_at IS NOT NULL AND deleted_at <= ?1",
                    [cutoff],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_page(&self, id: String) -> Result<PageData, BackendError> {
        let row = self
            .conn
            .query_row(
                "SELECT id, section_id, title, sort_key, template, doc_json, rev, created_at, updated_at, deleted_at
                 FROM pages
                 WHERE id = ?1",
                [&id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, i64>(6)?,
                        row.get::<_, i64>(7)?,
                        row.get::<_, i64>(8)?,
                        row.get::<_, Option<i64>>(9)?,
                    ))
                },
            )
            .optional()?;
        let Some((
            page_id,
            section_id,
            title,
            sort_key,
            template,
            doc_json,
            rev,
            created_at,
            updated_at,
            deleted_at,
        )) = row
        else {
            return Err(BackendError::NotFound(format!("page {id}")));
        };
        let ink_words = fetch_ink_words(&self.conn, &page_id)?;
        let sketches = fetch_sketches(&self.conn, &page_id)?;
        Ok(PageData {
            id: page_id,
            section_id,
            title,
            sort_key,
            template,
            doc_json,
            rev,
            created_at,
            updated_at,
            deleted_at,
            ink_words,
            sketches,
        })
    }

    pub fn save_page(&mut self, payload: SavePagePayload) -> Result<i64, BackendError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current_rev: Option<i64> = tx
            .query_row(
                "SELECT rev FROM pages WHERE id = ?1",
                [&payload.id],
                |row| row.get(0),
            )
            .optional()?;
        let Some(actual_rev) = current_rev else {
            return Err(BackendError::NotFound(format!("page {}", payload.id)));
        };
        if actual_rev != payload.base_rev {
            return Err(BackendError::StaleRevision {
                page_id: payload.id,
                expected: payload.base_rev,
                actual: actual_rev,
            });
        }
        let new_rev = actual_rev + 1;
        let now = now_unix_ms();

        match payload.title {
            Some(ref new_title) => {
                tx.execute(
                    "UPDATE pages SET title = ?1, doc_json = ?2, rev = ?3, updated_at = ?4 WHERE id = ?5",
                    params![new_title, payload.doc_json, new_rev, now, payload.id],
                )?;
            }
            None => {
                tx.execute(
                    "UPDATE pages SET doc_json = ?1, rev = ?2, updated_at = ?3 WHERE id = ?4",
                    params![payload.doc_json, new_rev, now, payload.id],
                )?;
            }
        }

        for ink_id in &payload.ink_deletes {
            tx.execute(
                "DELETE FROM ink_words WHERE id = ?1 AND page_id = ?2",
                params![ink_id, payload.id],
            )?;
        }
        for word in &payload.ink_upserts {
            upsert_ink_word(&tx, &payload.id, word)?;
        }

        for sketch_id in &payload.sketch_deletes {
            tx.execute(
                "DELETE FROM sketches WHERE id = ?1 AND page_id = ?2",
                params![sketch_id, payload.id],
            )?;
        }
        for sketch in &payload.sketch_upserts {
            upsert_sketch(&tx, &payload.id, sketch)?;
        }

        tx.execute("DELETE FROM headings WHERE page_id = ?1", [&payload.id])?;
        for heading in &payload.headings {
            tx.execute(
                "INSERT INTO headings (page_id, block_id, level, text, position)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(page_id, block_id) DO UPDATE SET
                   level = excluded.level,
                   text = excluded.text,
                   position = excluded.position",
                params![
                    payload.id,
                    heading.block_id,
                    heading.level,
                    heading.text,
                    heading.position,
                ],
            )?;
        }

        tx.commit()?;
        Ok(new_rev)
    }

    pub fn save_draft(&self, page_id: String, strokes: Vec<u8>) -> Result<(), BackendError> {
        let exists: Option<i64> = self
            .conn
            .query_row("SELECT 1 FROM pages WHERE id = ?1", [&page_id], |row| {
                row.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(BackendError::NotFound(format!("page {page_id}")));
        }
        let now = now_unix_ms();
        self.conn.execute(
            "INSERT INTO drafts (page_id, strokes, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(page_id) DO UPDATE SET
               strokes = excluded.strokes,
               updated_at = excluded.updated_at",
            params![page_id, strokes, now],
        )?;
        Ok(())
    }

    pub fn get_draft(&self, page_id: String) -> Result<Option<Vec<u8>>, BackendError> {
        let strokes = self
            .conn
            .query_row(
                "SELECT strokes FROM drafts WHERE page_id = ?1",
                [&page_id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(strokes)
    }

    pub fn clear_draft(&self, page_id: String) -> Result<(), BackendError> {
        self.conn
            .execute("DELETE FROM drafts WHERE page_id = ?1", [&page_id])?;
        Ok(())
    }

    pub fn checkpoint(
        &mut self,
        page_id: String,
        label: Option<String>,
    ) -> Result<i64, BackendError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let page_row: Option<(i64, String)> = tx
            .query_row(
                "SELECT rev, doc_json FROM pages WHERE id = ?1",
                [&page_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((rev, doc_json)) = page_row else {
            return Err(BackendError::NotFound(format!("page {page_id}")));
        };
        let ink_words = fetch_ink_words(&tx, &page_id)?;
        let sketches = fetch_sketches(&tx, &page_id)?;
        let snapshot = PageSnapshot {
            doc_json,
            ink_words,
            sketches,
        };
        let encoded = serde_json::to_vec(&snapshot)?;
        let compressed = compress_blob(&encoded);
        let clean_label = label.filter(|s| !s.trim().is_empty());
        let now = now_unix_ms();

        tx.execute(
            "INSERT INTO page_versions (page_id, rev, label, created_at, snapshot)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![page_id, rev, clean_label, now, compressed],
        )?;
        let version_id = tx.last_insert_rowid();

        tx.execute(
            "DELETE FROM page_versions
             WHERE page_id = ?1
               AND label IS NULL
               AND id NOT IN (
                 SELECT id FROM page_versions
                 WHERE page_id = ?1 AND label IS NULL
                 ORDER BY created_at DESC, id DESC
                 LIMIT ?2
               )",
            params![page_id, MAX_UNLABELLED_VERSIONS],
        )?;

        tx.commit()?;
        Ok(version_id)
    }

    pub fn list_versions(&self, page_id: String) -> Result<Vec<PageVersionSummary>, BackendError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, page_id, rev, label, created_at
             FROM page_versions
             WHERE page_id = ?1
             ORDER BY created_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([&page_id], |row| {
            Ok(PageVersionSummary {
                id: row.get(0)?,
                page_id: row.get(1)?,
                rev: row.get(2)?,
                label: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn restore_version(&mut self, version_id: i64) -> Result<PageData, BackendError> {
        let page_id = {
            let tx = self
                .conn
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            let version_row: Option<(String, Vec<u8>)> = tx
                .query_row(
                    "SELECT page_id, snapshot FROM page_versions WHERE id = ?1",
                    [version_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            let Some((page_id, compressed)) = version_row else {
                return Err(BackendError::NotFound(format!("version {version_id}")));
            };
            let raw = decompress_blob(&compressed)?;
            let snapshot: PageSnapshot = serde_json::from_slice(&raw)?;

            let current_rev: Option<i64> = tx
                .query_row("SELECT rev FROM pages WHERE id = ?1", [&page_id], |row| {
                    row.get(0)
                })
                .optional()?;
            let Some(rev) = current_rev else {
                return Err(BackendError::NotFound(format!("page {page_id}")));
            };
            let new_rev = rev + 1;
            let now = now_unix_ms();
            tx.execute(
                "UPDATE pages SET doc_json = ?1, rev = ?2, updated_at = ?3 WHERE id = ?4",
                params![snapshot.doc_json, new_rev, now, page_id],
            )?;
            tx.execute("DELETE FROM ink_words WHERE page_id = ?1", [&page_id])?;
            for word in &snapshot.ink_words {
                let mut normalized = word.clone();
                normalized.page_id = page_id.clone();
                upsert_ink_word(&tx, &page_id, &normalized)?;
            }
            tx.execute("DELETE FROM sketches WHERE page_id = ?1", [&page_id])?;
            for sketch in &snapshot.sketches {
                let mut normalized = sketch.clone();
                normalized.page_id = page_id.clone();
                upsert_sketch(&tx, &page_id, &normalized)?;
            }
            tx.commit()?;
            page_id
        };
        self.get_page(page_id)
    }

    pub fn get_settings(&self) -> Result<HashMap<String, String>, BackendError> {
        let mut stmt = self.conn.prepare("SELECT key, value FROM settings")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        let mut out = HashMap::new();
        for item in rows {
            let (k, v) = item?;
            out.insert(k, v);
        }
        Ok(out)
    }

    pub fn set_setting(&self, key: String, value: String) -> Result<(), BackendError> {
        if key.is_empty() {
            return Err(BackendError::InvalidInput(
                "setting key cannot be empty".to_owned(),
            ));
        }
        self.conn.execute(
            "INSERT INTO settings (key, value)
             VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn list_templates(&self) -> Result<Vec<TemplateRecord>, BackendError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name, doc_json FROM templates ORDER BY name ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok(TemplateRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                doc_json: row.get(2)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn upsert_template(
        &self,
        id: String,
        name: String,
        doc_json: String,
    ) -> Result<TemplateRecord, BackendError> {
        let trimmed_id = id.trim();
        if trimmed_id.is_empty() {
            return Err(BackendError::InvalidInput(
                "template id cannot be empty".to_owned(),
            ));
        }
        let trimmed_name = name.trim();
        if trimmed_name.is_empty() {
            return Err(BackendError::InvalidInput(
                "template name cannot be empty".to_owned(),
            ));
        }
        let parsed: Value = serde_json::from_str(&doc_json)?;
        let is_doc = parsed
            .as_object()
            .and_then(|obj| obj.get("type"))
            .and_then(Value::as_str)
            == Some("doc");
        if !is_doc {
            return Err(BackendError::InvalidInput(
                "template doc_json must be a JSON object with type \"doc\"".to_owned(),
            ));
        }
        let clean_id = trimmed_id.to_owned();
        let clean_name = trimmed_name.to_owned();
        self.conn.execute(
            "INSERT INTO templates (id, name, doc_json)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               doc_json = excluded.doc_json",
            params![clean_id, clean_name, doc_json],
        )?;
        Ok(TemplateRecord {
            id: clean_id,
            name: clean_name,
            doc_json,
        })
    }

    pub fn delete_template(&self, id: String) -> Result<(), BackendError> {
        let affected = self
            .conn
            .execute("DELETE FROM templates WHERE id = ?1", [&id])?;
        if affected == 0 {
            return Err(BackendError::NotFound(format!("template {id}")));
        }
        Ok(())
    }
}
