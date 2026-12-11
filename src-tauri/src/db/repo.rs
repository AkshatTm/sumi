use std::collections::{HashMap, HashSet};

use ink_core::codec::{compress_blob, decompress_blob};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::Value;
use ulid::Ulid;

use crate::db::models::{
    BacklinkSummary, HeadingRecord, InkWordRecord, NodeKind, NotebookNode, PageData, PageSnapshot,
    PageSummary, PageVersionSnapshot, PageVersionSummary, PendingInkWord, SavePagePayload,
    SearchHit, SearchMatchField, SectionNode, SketchRecord, TemplateRecord, TrashedPageSummary,
    TreeResponse,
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
    let node_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
    if node_type == "text" {
        if let Some(text) = obj.get("text").and_then(Value::as_str) {
            out.push_str(text);
        }
        return;
    }
    if node_type == "hardBreak" {
        out.push(' ');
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
    let node_type = obj.get("type").and_then(Value::as_str);
    if matches!(node_type, Some("paragraph" | "sumiParagraph")) {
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

struct TextSection {
    block_id: Option<String>,
    text: String,
}

struct CalloutSection {
    block_id: Option<String>,
    kind: String,
    text: String,
}

struct InkRefLocation {
    word_id: String,
    block_id: Option<String>,
}

struct DocSections {
    body_parts: Vec<TextSection>,
    code_parts: Vec<TextSection>,
    callouts: Vec<CalloutSection>,
    ink_locations: Vec<InkRefLocation>,
}

fn push_space_separated(out: &mut String, piece: &str) {
    let trimmed = piece.trim();
    if trimmed.is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push(' ');
    }
    out.push_str(trimmed);
}

fn collect_callout_text(node: &Value, out: &mut String) {
    let Some(obj) = node.as_object() else {
        return;
    };
    let node_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
    match node_type {
        "codeBlock" | "inkWord" | "sketch" | "divider" => {}
        "paragraph" | "sumiParagraph" | "heading" | "todoItem" => {
            let mut line = String::new();
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    collect_inline_text(child, &mut line);
                }
            }
            push_space_separated(out, &line);
        }
        "toggle" => {
            if let Some(summary) = obj
                .get("attrs")
                .and_then(Value::as_object)
                .and_then(|a| a.get("summary"))
                .and_then(Value::as_str)
            {
                push_space_separated(out, summary);
            }
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    collect_callout_text(child, out);
                }
            }
        }
        "text" => {
            if let Some(text) = obj.get("text").and_then(Value::as_str) {
                push_space_separated(out, text);
            }
        }
        _ => {
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    collect_callout_text(child, out);
                }
            }
        }
    }
}

fn collect_inline_text(node: &Value, out: &mut String) {
    let Some(obj) = node.as_object() else {
        return;
    };
    let node_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
    match node_type {
        "text" => {
            if let Some(text) = obj.get("text").and_then(Value::as_str) {
                out.push_str(text);
            }
        }
        "hardBreak" => out.push(' '),
        "inkWord" | "codeBlock" | "callout" | "sketch" | "divider" => {}
        _ => {
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    collect_inline_text(child, out);
                }
            }
        }
    }
}

fn visit_doc_node(
    node: &Value,
    current_block_id: Option<&str>,
    in_callout: bool,
    out: &mut DocSections,
) {
    let Some(obj) = node.as_object() else {
        return;
    };
    let node_type = obj.get("type").and_then(Value::as_str).unwrap_or("");
    let own_id = obj
        .get("attrs")
        .and_then(Value::as_object)
        .and_then(|a| a.get("id"))
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .map(str::to_owned);
    let active_block_id = own_id.as_deref().or(current_block_id);

    match node_type {
        "codeBlock" => {
            let mut text = String::new();
            collect_node_text(node, &mut text);
            if !text.trim().is_empty() {
                out.code_parts.push(TextSection {
                    block_id: active_block_id.map(str::to_owned),
                    text,
                });
            }
        }
        "callout" => {
            let raw_kind = obj
                .get("attrs")
                .and_then(Value::as_object)
                .and_then(|a| a.get("kind"))
                .and_then(Value::as_str)
                .unwrap_or("key")
                .trim();
            let kind = if raw_kind.is_empty() {
                "key".to_owned()
            } else {
                raw_kind.to_owned()
            };
            let mut text = String::new();
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    collect_callout_text(child, &mut text);
                }
            }
            out.callouts.push(CalloutSection {
                block_id: active_block_id.map(str::to_owned),
                kind,
                text,
            });
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    visit_doc_node(child, active_block_id, true, out);
                }
            }
        }
        "toggle" => {
            if !in_callout {
                if let Some(summary) = obj
                    .get("attrs")
                    .and_then(Value::as_object)
                    .and_then(|a| a.get("summary"))
                    .and_then(Value::as_str)
                {
                    if !summary.trim().is_empty() {
                        out.body_parts.push(TextSection {
                            block_id: active_block_id.map(str::to_owned),
                            text: summary.to_owned(),
                        });
                    }
                }
            }
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    visit_doc_node(child, active_block_id, in_callout, out);
                }
            }
        }
        "paragraph" | "sumiParagraph" | "heading" | "todoItem" => {
            if !in_callout {
                let mut text = String::new();
                if let Some(children) = obj.get("content").and_then(Value::as_array) {
                    for child in children {
                        collect_inline_text(child, &mut text);
                    }
                }
                if !text.trim().is_empty() {
                    out.body_parts.push(TextSection {
                        block_id: active_block_id.map(str::to_owned),
                        text,
                    });
                }
            }
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    visit_doc_node(child, active_block_id, in_callout, out);
                }
            }
        }
        "listItem" => {
            if !in_callout {
                let mut direct = String::new();
                if let Some(children) = obj.get("content").and_then(Value::as_array) {
                    for child in children {
                        if child.get("type").and_then(Value::as_str) == Some("text") {
                            collect_inline_text(child, &mut direct);
                        }
                    }
                }
                if !direct.trim().is_empty() {
                    out.body_parts.push(TextSection {
                        block_id: active_block_id.map(str::to_owned),
                        text: direct,
                    });
                }
            }
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    visit_doc_node(child, active_block_id, in_callout, out);
                }
            }
        }
        "inkWord" => {
            if let Some(word_id) = obj
                .get("attrs")
                .and_then(Value::as_object)
                .and_then(|a| a.get("id"))
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
            {
                out.ink_locations.push(InkRefLocation {
                    word_id: word_id.to_owned(),
                    block_id: current_block_id.map(str::to_owned),
                });
            }
        }
        _ => {
            if let Some(children) = obj.get("content").and_then(Value::as_array) {
                for child in children {
                    visit_doc_node(child, active_block_id, in_callout, out);
                }
            }
        }
    }
}

fn extract_doc_sections(doc: &Value) -> DocSections {
    let mut out = DocSections {
        body_parts: Vec::new(),
        code_parts: Vec::new(),
        callouts: Vec::new(),
        ink_locations: Vec::new(),
    };
    visit_doc_node(doc, None, false, &mut out);
    out
}

fn target_id_from_attrs(
    attrs: &serde_json::Map<String, Value>,
    allow_page_id_attr: bool,
) -> Option<String> {
    if let Some(href) = attrs.get("href").and_then(Value::as_str) {
        if let Some(rest) = href.strip_prefix("sumi://page/") {
            let target = rest.split(['?', '#', '/']).next().unwrap_or("").trim();
            if !target.is_empty() {
                return Some(target.to_owned());
            }
        }
    }
    if allow_page_id_attr {
        if let Some(page_id) = attrs.get("pageId").and_then(Value::as_str) {
            let target = page_id.trim();
            if !target.is_empty() {
                return Some(target.to_owned());
            }
        }
    }
    None
}

fn collect_page_links_recursive(
    value: &Value,
    self_page_id: &str,
    seen: &mut HashSet<String>,
    out: &mut Vec<String>,
) {
    match value {
        Value::Object(obj) => {
            if obj.get("type").and_then(Value::as_str) == Some("pageLink") {
                if let Some(attrs) = obj.get("attrs").and_then(Value::as_object) {
                    if let Some(target) = target_id_from_attrs(attrs, true) {
                        if target != self_page_id && seen.insert(target.clone()) {
                            out.push(target);
                        }
                    }
                }
            }
            if let Some(Value::Array(marks)) = obj.get("marks") {
                for mark in marks {
                    let Some(mark_obj) = mark.as_object() else {
                        continue;
                    };
                    let mark_type = mark_obj.get("type").and_then(Value::as_str);
                    if !matches!(mark_type, Some("pageLink" | "link")) {
                        continue;
                    }
                    let Some(attrs) = mark_obj.get("attrs").and_then(Value::as_object) else {
                        continue;
                    };
                    let allow_page_id = mark_type == Some("pageLink");
                    if let Some(target) = target_id_from_attrs(attrs, allow_page_id) {
                        if target != self_page_id && seen.insert(target.clone()) {
                            out.push(target);
                        }
                    }
                }
            }
            for child in obj.values() {
                collect_page_links_recursive(child, self_page_id, seen, out);
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_page_links_recursive(item, self_page_id, seen, out);
            }
        }
        _ => {}
    }
}

fn extract_page_links(doc: &Value, self_page_id: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    collect_page_links_recursive(doc, self_page_id, &mut seen, &mut out);
    out
}

fn sync_page_links(conn: &Connection, from_page: &str, doc: &Value) -> Result<(), BackendError> {
    conn.execute("DELETE FROM page_links WHERE from_page = ?1", [from_page])?;
    let targets = extract_page_links(doc, from_page);
    for target in targets {
        conn.execute(
            "INSERT OR IGNORE INTO page_links (from_page, to_page)
             SELECT ?1, id FROM pages WHERE id = ?2",
            params![from_page, target],
        )?;
    }
    Ok(())
}

fn rebuild_page_fts_on_conn(conn: &Connection, page_id: &str) -> Result<(), BackendError> {
    let page_row: Option<(String, String)> = conn
        .query_row(
            "SELECT title, doc_json FROM pages WHERE id = ?1",
            [page_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    conn.execute("DELETE FROM page_fts WHERE page_id = ?1", [page_id])?;
    let Some((title, doc_json)) = page_row else {
        return Ok(());
    };

    let sections = match serde_json::from_str::<Value>(&doc_json) {
        Ok(parsed) => extract_doc_sections(&parsed),
        Err(_) => DocSections {
            body_parts: Vec::new(),
            code_parts: Vec::new(),
            callouts: Vec::new(),
            ink_locations: Vec::new(),
        },
    };

    let body = sections
        .body_parts
        .iter()
        .map(|part| part.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let code = sections
        .code_parts
        .iter()
        .map(|part| part.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let callouts = sections
        .callouts
        .iter()
        .map(|callout| {
            if callout.text.trim().is_empty() {
                format!("[{}]", callout.kind)
            } else {
                format!("[{}] {}", callout.kind, callout.text)
            }
        })
        .collect::<Vec<_>>()
        .join("\n");

    let mut ink_stmt = conn.prepare(
        "SELECT recognized_text
         FROM ink_words
         WHERE page_id = ?1
           AND recognized_text IS NOT NULL
           AND TRIM(recognized_text) != ''
         ORDER BY id ASC",
    )?;
    let ink_rows = ink_stmt.query_map([page_id], |row| row.get::<_, String>(0))?;
    let mut ink_words = Vec::new();
    for item in ink_rows {
        ink_words.push(item?);
    }
    let ink_text = ink_words.join(" ");

    conn.execute(
        "INSERT INTO page_fts (page_id, title, body, code, ink_text, callouts)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![page_id, title, body, code, ink_text, callouts],
    )?;
    Ok(())
}

fn rebuild_page_index(
    conn: &Connection,
    page_id: &str,
    doc_json: &str,
) -> Result<(), BackendError> {
    if let Ok(parsed) = serde_json::from_str::<Value>(doc_json) {
        sync_page_links(conn, page_id, &parsed)?;
    } else {
        conn.execute("DELETE FROM page_links WHERE from_page = ?1", [page_id])?;
    }
    rebuild_page_fts_on_conn(conn, page_id)
}

fn tokenize_text(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    for ch in input.chars() {
        if ch.is_alphanumeric() {
            for lower in ch.to_lowercase() {
                current.push(lower);
            }
        } else if !current.is_empty() {
            tokens.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn text_matches_all_tokens(text: &str, query_tokens: &[String]) -> bool {
    if query_tokens.is_empty() {
        return true;
    }
    let doc_tokens = tokenize_text(text);
    query_tokens
        .iter()
        .all(|qt| doc_tokens.iter().any(|dt| dt.starts_with(qt)))
}

fn text_matches_any_token(text: &str, query_tokens: &[String]) -> bool {
    if query_tokens.is_empty() {
        return false;
    }
    let doc_tokens = tokenize_text(text);
    query_tokens
        .iter()
        .any(|qt| doc_tokens.iter().any(|dt| dt.starts_with(qt)))
}

fn find_first_token_byte_offset(compact: &str, query_tokens: &[String]) -> Option<usize> {
    if query_tokens.is_empty() {
        return None;
    }
    let mut tok_start: Option<usize> = None;
    let mut tok_buf = String::new();
    for (idx, ch) in compact.char_indices() {
        if ch.is_alphanumeric() {
            if tok_start.is_none() {
                tok_start = Some(idx);
            }
            for lower in ch.to_lowercase() {
                tok_buf.push(lower);
            }
        } else if let Some(start) = tok_start.take() {
            if query_tokens.iter().any(|qt| tok_buf.starts_with(qt)) {
                return Some(start);
            }
            tok_buf.clear();
        }
    }
    if let Some(start) = tok_start {
        if query_tokens.iter().any(|qt| tok_buf.starts_with(qt)) {
            return Some(start);
        }
    }
    None
}

fn slice_char_window(
    compact: &str,
    center_byte: usize,
    before_chars: usize,
    max_chars: usize,
) -> String {
    let char_offsets: Vec<usize> = compact.char_indices().map(|(b, _)| b).collect();
    if char_offsets.is_empty() {
        return String::new();
    }
    let total_chars = char_offsets.len();
    if total_chars <= max_chars {
        return compact.to_owned();
    }
    let match_char_idx = char_offsets
        .partition_point(|&b| b < center_byte)
        .min(total_chars - 1);
    let mut start_char = match_char_idx.saturating_sub(before_chars);
    let end_char = (start_char + max_chars).min(total_chars);
    if end_char - start_char < max_chars {
        start_char = end_char.saturating_sub(max_chars);
    }
    let start_byte = char_offsets[start_char];
    let end_byte = if end_char >= total_chars {
        compact.len()
    } else {
        char_offsets[end_char]
    };
    let slice = compact[start_byte..end_byte].trim();
    let mut out = String::new();
    if start_char > 0 {
        out.push_str("...");
    }
    out.push_str(slice);
    if end_char < total_chars {
        out.push_str("...");
    }
    out
}

fn extract_snippet(text: &str, raw_query: &str, tokens: &[String]) -> String {
    let compact = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.is_empty() {
        return String::new();
    }
    let trimmed_query = raw_query.trim();
    let match_byte = if !trimmed_query.is_empty() && compact.is_ascii() && trimmed_query.is_ascii()
    {
        let lower_compact = compact.to_ascii_lowercase();
        let lower_query = trimmed_query.to_ascii_lowercase();
        lower_compact
            .find(&lower_query)
            .or_else(|| find_first_token_byte_offset(&compact, tokens))
            .unwrap_or(0)
    } else {
        find_first_token_byte_offset(&compact, tokens).unwrap_or(0)
    };
    slice_char_window(&compact, match_byte, 36, 120)
}

fn fetch_ink_words_text(
    conn: &Connection,
    page_id: &str,
) -> Result<Vec<(String, String)>, BackendError> {
    let mut stmt = conn.prepare(
        "SELECT id, recognized_text
         FROM ink_words
         WHERE page_id = ?1
           AND recognized_text IS NOT NULL
           AND TRIM(recognized_text) != ''
         ORDER BY id ASC",
    )?;
    let rows = stmt.query_map([page_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

struct SearchPageRow<'a> {
    page_id: &'a str,
    title: &'a str,
    notebook_name: &'a str,
    section_name: &'a str,
    doc_json: &'a str,
}

fn build_search_hit(
    conn: &Connection,
    row: &SearchPageRow<'_>,
    raw_query: &str,
    tokens: &[String],
    callout_kind: Option<&str>,
) -> Result<Option<SearchHit>, BackendError> {
    let SearchPageRow {
        page_id,
        title,
        notebook_name,
        section_name,
        doc_json,
    } = *row;
    let sections = match serde_json::from_str::<Value>(doc_json) {
        Ok(parsed) => extract_doc_sections(&parsed),
        Err(_) => DocSections {
            body_parts: Vec::new(),
            code_parts: Vec::new(),
            callouts: Vec::new(),
            ink_locations: Vec::new(),
        },
    };

    if let Some(target_kind) = callout_kind {
        let matching_callouts: Vec<&CalloutSection> = sections
            .callouts
            .iter()
            .filter(|c| c.kind.eq_ignore_ascii_case(target_kind))
            .collect();
        if matching_callouts.is_empty() {
            return Ok(None);
        }
        let chosen = if tokens.is_empty() {
            matching_callouts.first().copied()
        } else {
            matching_callouts
                .iter()
                .copied()
                .find(|c| text_matches_all_tokens(&c.text, tokens))
                .or_else(|| {
                    matching_callouts
                        .iter()
                        .copied()
                        .find(|c| text_matches_any_token(&c.text, tokens))
                })
        };
        let Some(callout) = chosen else {
            return Ok(None);
        };
        let snippet_source = if callout.text.trim().is_empty() {
            format!("[{}]", callout.kind)
        } else {
            callout.text.clone()
        };
        let snippet = extract_snippet(&snippet_source, raw_query, tokens);
        return Ok(Some(SearchHit {
            page_id: page_id.to_owned(),
            title: title.to_owned(),
            notebook_name: notebook_name.to_owned(),
            section_name: section_name.to_owned(),
            snippet,
            block_id: callout.block_id.clone(),
            matched_field: SearchMatchField::Callout,
        }));
    }

    let ink_words = fetch_ink_words_text(conn, page_id)?;
    let ink_combined = ink_words
        .iter()
        .map(|(_, text)| text.as_str())
        .collect::<Vec<_>>()
        .join(" ");

    let find_ink_block = |match_tokens: &[String]| -> Option<String> {
        let matched_word_id = ink_words
            .iter()
            .find(|(_, text)| text_matches_all_tokens(text, match_tokens))
            .or_else(|| {
                ink_words
                    .iter()
                    .find(|(_, text)| text_matches_any_token(text, match_tokens))
            })
            .or_else(|| ink_words.first())
            .map(|(id, _)| id.as_str())?;
        sections
            .ink_locations
            .iter()
            .find(|loc| loc.word_id == matched_word_id)
            .and_then(|loc| loc.block_id.clone())
    };

    let mut matched: Option<(SearchMatchField, Option<String>, String)> = None;

    for strict in [true, false] {
        let matcher = |text: &str| -> bool {
            if strict {
                text_matches_all_tokens(text, tokens)
            } else {
                text_matches_any_token(text, tokens)
            }
        };
        if matcher(title) {
            matched = Some((SearchMatchField::Title, None, title.to_owned()));
            break;
        }
        if let Some(callout) = sections.callouts.iter().find(|c| matcher(&c.text)) {
            matched = Some((
                SearchMatchField::Callout,
                callout.block_id.clone(),
                callout.text.clone(),
            ));
            break;
        }
        if let Some(code) = sections.code_parts.iter().find(|c| matcher(&c.text)) {
            matched = Some((
                SearchMatchField::Code,
                code.block_id.clone(),
                code.text.clone(),
            ));
            break;
        }
        if let Some(body) = sections.body_parts.iter().find(|b| matcher(&b.text)) {
            matched = Some((
                SearchMatchField::Body,
                body.block_id.clone(),
                body.text.clone(),
            ));
            break;
        }
        if !ink_combined.is_empty() && matcher(&ink_combined) {
            matched = Some((
                SearchMatchField::Ink,
                find_ink_block(tokens),
                ink_combined.clone(),
            ));
            break;
        }
    }

    let Some((matched_field, block_id, source_text)) = matched else {
        return Ok(None);
    };
    let snippet = extract_snippet(&source_text, raw_query, tokens);
    Ok(Some(SearchHit {
        page_id: page_id.to_owned(),
        title: title.to_owned(),
        notebook_name: notebook_name.to_owned(),
        section_name: section_name.to_owned(),
        snippet,
        block_id,
        matched_field,
    }))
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
           recognized_text = CASE
             WHEN excluded.recognized_text IS NOT NULL THEN excluded.recognized_text
             WHEN ink_words.strokes = excluded.strokes THEN ink_words.recognized_text
             ELSE NULL
           END",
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
        rebuild_page_index(&tx, &id, &doc_json)?;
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
        match kind {
            NodeKind::Notebook => {
                let affected = self.conn.execute(
                    "UPDATE notebooks SET name = ?1, updated_at = ?2 WHERE id = ?3",
                    params![name, now, id],
                )?;
                if affected == 0 {
                    return Err(BackendError::NotFound(format!("{kind:?} {id}")));
                }
            }
            NodeKind::Section => {
                let affected = self.conn.execute(
                    "UPDATE sections SET name = ?1, updated_at = ?2 WHERE id = ?3",
                    params![name, now, id],
                )?;
                if affected == 0 {
                    return Err(BackendError::NotFound(format!("{kind:?} {id}")));
                }
            }
            NodeKind::Page => {
                let tx = self.conn.unchecked_transaction()?;
                let affected = tx.execute(
                    "UPDATE pages SET title = ?1, updated_at = ?2 WHERE id = ?3",
                    params![name, now, id],
                )?;
                if affected == 0 {
                    return Err(BackendError::NotFound(format!("{kind:?} {id}")));
                }
                rebuild_page_fts_on_conn(&tx, &id)?;
                tx.commit()?;
            }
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

        rebuild_page_index(&tx, &payload.id, &payload.doc_json)?;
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

    pub fn get_version_snapshot(
        &self,
        version_id: i64,
    ) -> Result<PageVersionSnapshot, BackendError> {
        struct VersionSnapshotRow {
            id: i64,
            page_id: String,
            rev: i64,
            label: Option<String>,
            created_at: i64,
            compressed: Vec<u8>,
            title: String,
        }

        let row = self
            .conn
            .query_row(
                "SELECT pv.id, pv.page_id, pv.rev, pv.label, pv.created_at, pv.snapshot,
                        COALESCE(p.title, 'Untitled')
                 FROM page_versions pv
                 LEFT JOIN pages p ON p.id = pv.page_id
                 WHERE pv.id = ?1",
                [version_id],
                |row| {
                    Ok(VersionSnapshotRow {
                        id: row.get(0)?,
                        page_id: row.get(1)?,
                        rev: row.get(2)?,
                        label: row.get(3)?,
                        created_at: row.get(4)?,
                        compressed: row.get(5)?,
                        title: row.get(6)?,
                    })
                },
            )
            .optional()?;
        let Some(row) = row else {
            return Err(BackendError::NotFound(format!("version {version_id}")));
        };
        let raw = decompress_blob(&row.compressed)?;
        let snapshot: PageSnapshot = serde_json::from_slice(&raw)?;
        Ok(PageVersionSnapshot {
            id: row.id,
            page_id: row.page_id,
            rev: row.rev,
            label: row.label,
            created_at: row.created_at,
            title: row.title,
            doc_json: snapshot.doc_json,
            ink_word_count: snapshot.ink_words.len(),
            sketch_count: snapshot.sketches.len(),
        })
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
            tx.execute("DELETE FROM headings WHERE page_id = ?1", [&page_id])?;
            if let Ok(parsed) = serde_json::from_str::<Value>(&snapshot.doc_json) {
                let mut headings = Vec::new();
                collect_headings(&parsed, &mut headings);
                for heading in &headings {
                    tx.execute(
                        "INSERT INTO headings (page_id, block_id, level, text, position)
                         VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![
                            page_id,
                            heading.block_id,
                            heading.level,
                            heading.text,
                            heading.position
                        ],
                    )?;
                }
            }
            rebuild_page_index(&tx, &page_id, &snapshot.doc_json)?;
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

    pub fn search(
        &self,
        query: &str,
        callout_kind: Option<&str>,
    ) -> Result<Vec<SearchHit>, BackendError> {
        let trimmed_query = query.trim();
        let normalized_kind = callout_kind.map(str::trim).filter(|s| !s.is_empty());
        if trimmed_query.is_empty() && normalized_kind.is_none() {
            return Ok(Vec::new());
        }

        let tokens = tokenize_text(trimmed_query);
        if !trimmed_query.is_empty() && tokens.is_empty() {
            return Ok(Vec::new());
        }

        let mut rows_data: Vec<(String, String, String, String, String)> = Vec::new();
        if tokens.is_empty() {
            if let Some(kind) = normalized_kind {
                let kind_tokens = tokenize_text(kind);
                if kind_tokens.is_empty() {
                    return Ok(Vec::new());
                }
                let mut stmt = self.conn.prepare(
                    "SELECT p.id, p.title, n.name, s.name, p.doc_json
                     FROM pages p
                     JOIN sections s ON s.id = p.section_id
                     JOIN notebooks n ON n.id = s.notebook_id
                     WHERE p.deleted_at IS NULL
                       AND p.doc_json LIKE '%callout%'
                     ORDER BY p.updated_at DESC, p.title ASC
                     LIMIT 200",
                )?;
                let rows = stmt.query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                    ))
                })?;
                for item in rows {
                    rows_data.push(item?);
                }
            }
        } else {
            let fts_expr = if normalized_kind.is_some() {
                tokens
                    .iter()
                    .map(|t| format!("callouts : \"{t}\"*"))
                    .collect::<Vec<_>>()
                    .join(" AND ")
            } else {
                tokens
                    .iter()
                    .map(|t| format!("\"{t}\"*"))
                    .collect::<Vec<_>>()
                    .join(" AND ")
            };
            let mut stmt = self.conn.prepare(
                "SELECT p.id, p.title, n.name, s.name, p.doc_json
                 FROM page_fts
                 JOIN pages p ON p.id = page_fts.page_id
                 JOIN sections s ON s.id = p.section_id
                 JOIN notebooks n ON n.id = s.notebook_id
                 WHERE page_fts MATCH ?1
                   AND p.deleted_at IS NULL
                 ORDER BY bm25(page_fts, 0.0, 10.0, 2.0, 2.0, 4.0, 3.0) ASC, p.updated_at DESC
                 LIMIT 100",
            )?;
            let rows = stmt.query_map([&fts_expr], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })?;
            for item in rows {
                rows_data.push(item?);
            }
        }

        let mut hits = Vec::new();
        for (page_id, title, notebook_name, section_name, doc_json) in rows_data {
            if let Some(hit) = build_search_hit(
                &self.conn,
                &SearchPageRow {
                    page_id: &page_id,
                    title: &title,
                    notebook_name: &notebook_name,
                    section_name: &section_name,
                    doc_json: &doc_json,
                },
                trimmed_query,
                &tokens,
                normalized_kind,
            )? {
                hits.push(hit);
            }
        }
        Ok(hits)
    }

    pub fn list_backlinks(&self, page_id: &str) -> Result<Vec<BacklinkSummary>, BackendError> {
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.title, n.name, s.name
             FROM page_links pl
             JOIN pages p ON p.id = pl.from_page
             JOIN sections s ON s.id = p.section_id
             JOIN notebooks n ON n.id = s.notebook_id
             WHERE pl.to_page = ?1
               AND p.deleted_at IS NULL
             ORDER BY p.updated_at DESC, p.title ASC",
        )?;
        let rows = stmt.query_map([page_id], |row| {
            Ok(BacklinkSummary {
                page_id: row.get(0)?,
                title: row.get(1)?,
                notebook_name: row.get(2)?,
                section_name: row.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn rebuild_page_fts(&self, page_id: &str) -> Result<(), BackendError> {
        rebuild_page_fts_on_conn(&self.conn, page_id)
    }

    pub fn update_ink_recognized_text(
        &self,
        word_id: &str,
        text: &str,
    ) -> Result<String, BackendError> {
        let tx = self.conn.unchecked_transaction()?;
        let page_id: Option<String> = tx
            .query_row(
                "SELECT page_id FROM ink_words WHERE id = ?1",
                [word_id],
                |row| row.get(0),
            )
            .optional()?;
        let Some(page_id) = page_id else {
            return Err(BackendError::NotFound(format!("ink word {word_id}")));
        };
        let cleaned = text.trim();
        tx.execute(
            "UPDATE ink_words SET recognized_text = ?1 WHERE id = ?2",
            params![cleaned, word_id],
        )?;
        rebuild_page_fts_on_conn(&tx, &page_id)?;
        tx.commit()?;
        Ok(page_id)
    }

    pub fn list_pending_ink_words(
        &self,
        page_id: Option<&str>,
        limit: usize,
    ) -> Result<Vec<PendingInkWord>, BackendError> {
        let limit_i64 = i64::try_from(limit).unwrap_or(i64::MAX);
        let mut stmt = self.conn.prepare(
            "SELECT w.id, w.page_id, w.strokes
             FROM ink_words w
             JOIN pages p ON p.id = w.page_id
             WHERE p.deleted_at IS NULL
               AND w.recognized_text IS NULL
               AND (?1 IS NULL OR w.page_id = ?1)
             ORDER BY w.id ASC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![page_id, limit_i64], |row| {
            Ok(PendingInkWord {
                id: row.get(0)?,
                page_id: row.get(1)?,
                strokes: row.get(2)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn count_pending_ink_words(&self) -> Result<usize, BackendError> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*)
             FROM ink_words w
             JOIN pages p ON p.id = w.page_id
             WHERE p.deleted_at IS NULL
               AND w.recognized_text IS NULL",
            [],
            |row| row.get(0),
        )?;
        Ok(usize::try_from(count.max(0)).unwrap_or(usize::MAX))
    }

    pub fn apply_recognized_ink_batch(
        &mut self,
        updates: &[(String, String, Vec<u8>, String)],
    ) -> Result<u32, BackendError> {
        if updates.is_empty() {
            return Ok(0);
        }
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut touched_pages = HashSet::new();
        let mut updated_count = 0u32;
        for (word_id, page_id, original_strokes, text) in updates {
            let affected = tx.execute(
                "UPDATE ink_words
                 SET recognized_text = ?1
                 WHERE id = ?2 AND strokes = ?3",
                params![text.trim(), word_id, original_strokes],
            )?;
            if affected > 0 {
                updated_count += 1;
                touched_pages.insert(page_id.as_str());
            }
        }
        for page_id in touched_pages {
            rebuild_page_fts_on_conn(&tx, page_id)?;
        }
        tx.commit()?;
        Ok(updated_count)
    }
}
