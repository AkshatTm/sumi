use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use ulid::Ulid;

use crate::db::time::now_unix_ms;
use crate::db::Database;
use crate::error::BackendError;

const MIN_ZOOM: f64 = 0.5;
const MAX_ZOOM: f64 = 2.0;
const COPY_SORT_SUFFIX: char = 'V';

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMeta {
    pub page_id: String,
    pub starred: bool,
    pub zoom: Option<f64>,
}

fn remap_id(doc_json: &mut String, old_id: &str) -> String {
    let new_id = Ulid::new().to_string();
    *doc_json = doc_json.replace(old_id, &new_id);
    new_id
}

fn require_live_page(db: &Database, id: &str) -> Result<(), BackendError> {
    let exists: Option<i64> = db
        .conn()
        .query_row(
            "SELECT 1 FROM pages WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |row| row.get(0),
        )
        .optional()?;
    match exists {
        Some(_) => Ok(()),
        None => Err(BackendError::NotFound(format!("page {id}"))),
    }
}

impl Database {
    pub fn list_page_meta(&self) -> Result<Vec<PageMeta>, BackendError> {
        let mut stmt = self
            .conn()
            .prepare("SELECT page_id, starred, zoom FROM page_meta")?;
        let rows = stmt.query_map([], |row| {
            Ok(PageMeta {
                page_id: row.get(0)?,
                starred: row.get::<_, i64>(1)? != 0,
                zoom: row.get(2)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn set_page_starred(&self, id: String, starred: bool) -> Result<(), BackendError> {
        require_live_page(self, &id)?;
        self.conn().execute(
            "INSERT INTO page_meta (page_id, starred) VALUES (?1, ?2)
             ON CONFLICT(page_id) DO UPDATE SET starred = excluded.starred",
            params![id, i64::from(starred)],
        )?;
        Ok(())
    }

    pub fn set_page_zoom(&self, id: String, zoom: f64) -> Result<(), BackendError> {
        if !zoom.is_finite() || !(MIN_ZOOM..=MAX_ZOOM).contains(&zoom) {
            return Err(BackendError::InvalidInput(format!(
                "zoom must be between {MIN_ZOOM} and {MAX_ZOOM}"
            )));
        }
        require_live_page(self, &id)?;
        self.conn().execute(
            "INSERT INTO page_meta (page_id, starred, zoom) VALUES (?1, 0, ?2)
             ON CONFLICT(page_id) DO UPDATE SET zoom = excluded.zoom",
            params![id, zoom],
        )?;
        Ok(())
    }

    pub fn duplicate_page(&mut self, id: String) -> Result<String, BackendError> {
        let source = self.get_page(id.clone())?;
        if source.deleted_at.is_some() {
            return Err(BackendError::NotFound(format!("page {id}")));
        }
        let images = self.list_page_images(&id)?;
        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;

        let new_id = Ulid::new().to_string();
        let title = format!("{} (copy)", source.title);
        let mut doc_json = source.doc_json.clone();
        let mut sort_key = format!("{}{COPY_SORT_SUFFIX}", source.sort_key);
        loop {
            let taken: Option<i64> = tx
                .query_row(
                    "SELECT 1 FROM pages WHERE section_id = ?1 AND sort_key = ?2",
                    params![source.section_id, sort_key],
                    |row| row.get(0),
                )
                .optional()?;
            if taken.is_none() {
                break;
            }
            sort_key.push(COPY_SORT_SUFFIX);
        }

        let mut word_rows = Vec::with_capacity(source.ink_words.len());
        for word in &source.ink_words {
            word_rows.push((remap_id(&mut doc_json, &word.id), word));
        }
        let mut sketch_rows = Vec::with_capacity(source.sketches.len());
        for sketch in &source.sketches {
            sketch_rows.push((remap_id(&mut doc_json, &sketch.id), sketch));
        }
        let mut image_rows = Vec::with_capacity(images.len());
        for image in &images {
            image_rows.push((remap_id(&mut doc_json, &image.id), image));
        }

        let now = now_unix_ms();
        tx.execute(
            "INSERT INTO pages (id, section_id, title, sort_key, template, doc_json, rev, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?7, NULL)",
            params![
                new_id,
                source.section_id,
                title,
                sort_key,
                source.template,
                doc_json,
                now
            ],
        )?;
        for (word_id, word) in &word_rows {
            tx.execute(
                "INSERT INTO ink_words (id, page_id, size_level, color, width, height, baseline, strokes, raw_strokes, recognized_text)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    word_id,
                    new_id,
                    word.size_level,
                    word.color,
                    word.width,
                    word.height,
                    word.baseline,
                    word.strokes,
                    word.raw_strokes,
                    word.recognized_text
                ],
            )?;
        }
        for (sketch_id, sketch) in &sketch_rows {
            tx.execute(
                "INSERT INTO sketches (id, page_id, anchor_block, height_lines, strokes)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    sketch_id,
                    new_id,
                    sketch.anchor_block,
                    sketch.height_lines,
                    sketch.strokes
                ],
            )?;
        }
        for (image_id, image) in &image_rows {
            tx.execute(
                "INSERT INTO images (id, page_id, mime, width, height, data, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    image_id,
                    new_id,
                    image.mime,
                    image.width,
                    image.height,
                    image.data,
                    now
                ],
            )?;
        }
        tx.execute(
            "INSERT INTO headings (page_id, block_id, level, text, position)
             SELECT ?1, block_id, level, text, position FROM headings WHERE page_id = ?2",
            params![new_id, id],
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO page_links (from_page, to_page)
             SELECT ?1, to_page FROM page_links WHERE from_page = ?2",
            params![new_id, id],
        )?;
        tx.execute(
            "INSERT INTO page_fts (page_id, title, body, code, ink_text, callouts)
             SELECT ?1, ?2, body, code, ink_text, callouts FROM page_fts WHERE page_id = ?3",
            params![new_id, title, id],
        )?;
        tx.commit()?;
        Ok(new_id)
    }
}
