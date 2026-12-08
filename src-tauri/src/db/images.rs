use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use ulid::Ulid;

use crate::db::time::now_unix_ms;
use crate::db::Database;
use crate::error::BackendError;

pub const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;

const ALLOWED_MIMES: [&str; 4] = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const BASE64_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePayload {
    pub mime: String,
    pub width: i64,
    pub height: i64,
    pub data_base64: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredImage {
    pub id: String,
    pub mime: String,
    pub width: i64,
    pub height: i64,
    pub data: Vec<u8>,
}

pub fn extension_for_mime(mime: &str) -> &'static str {
    match mime {
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        _ => "png",
    }
}

pub fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(BASE64_ALPHABET[(triple >> 18) as usize & 63] as char);
        out.push(BASE64_ALPHABET[(triple >> 12) as usize & 63] as char);
        if chunk.len() > 1 {
            out.push(BASE64_ALPHABET[(triple >> 6) as usize & 63] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(BASE64_ALPHABET[triple as usize & 63] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn base64_value(byte: u8) -> Option<u32> {
    match byte {
        b'A'..=b'Z' => Some((byte - b'A') as u32),
        b'a'..=b'z' => Some((byte - b'a') as u32 + 26),
        b'0'..=b'9' => Some((byte - b'0') as u32 + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub fn base64_decode(text: &str) -> Result<Vec<u8>, BackendError> {
    let invalid = || BackendError::InvalidInput("image data is not valid base64".to_owned());
    let bytes: Vec<u8> = text
        .bytes()
        .filter(|byte| !byte.is_ascii_whitespace())
        .collect();
    if !bytes.len().is_multiple_of(4) {
        return Err(invalid());
    }
    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks(4) {
        let padding = chunk.iter().rev().take_while(|byte| **byte == b'=').count();
        if padding > 2 {
            return Err(invalid());
        }
        let mut triple = 0u32;
        for (index, byte) in chunk.iter().enumerate() {
            let value = if index >= 4 - padding {
                0
            } else {
                base64_value(*byte).ok_or_else(invalid)?
            };
            triple = (triple << 6) | value;
        }
        out.push((triple >> 16) as u8);
        if padding < 2 {
            out.push((triple >> 8) as u8);
        }
        if padding < 1 {
            out.push(triple as u8);
        }
    }
    Ok(out)
}

impl Database {
    pub fn save_image(
        &self,
        page_id: String,
        mime: String,
        width: i64,
        height: i64,
        data: Vec<u8>,
    ) -> Result<String, BackendError> {
        if !ALLOWED_MIMES.contains(&mime.as_str()) {
            return Err(BackendError::InvalidInput(format!(
                "unsupported image type: {mime}"
            )));
        }
        if data.is_empty() {
            return Err(BackendError::InvalidInput("image is empty".to_owned()));
        }
        if data.len() > MAX_IMAGE_BYTES {
            return Err(BackendError::InvalidInput(format!(
                "image is larger than {} MB",
                MAX_IMAGE_BYTES / (1024 * 1024)
            )));
        }
        if width <= 0 || height <= 0 {
            return Err(BackendError::InvalidInput(
                "image dimensions must be positive".to_owned(),
            ));
        }
        let exists: Option<i64> = self
            .conn()
            .query_row(
                "SELECT 1 FROM pages WHERE id = ?1 AND deleted_at IS NULL",
                [&page_id],
                |row| row.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Err(BackendError::NotFound(format!("page {page_id}")));
        }
        let id = Ulid::new().to_string();
        self.conn().execute(
            "INSERT INTO images (id, page_id, mime, width, height, data, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, page_id, mime, width, height, data, now_unix_ms()],
        )?;
        Ok(id)
    }

    pub fn get_image(&self, id: String) -> Result<ImagePayload, BackendError> {
        let row = self
            .conn()
            .query_row(
                "SELECT mime, width, height, data FROM images WHERE id = ?1",
                [&id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, Vec<u8>>(3)?,
                    ))
                },
            )
            .optional()?;
        match row {
            Some((mime, width, height, data)) => Ok(ImagePayload {
                mime,
                width,
                height,
                data_base64: base64_encode(&data),
            }),
            None => Err(BackendError::NotFound(format!("image {id}"))),
        }
    }

    pub fn list_page_images(&self, page_id: &str) -> Result<Vec<StoredImage>, BackendError> {
        let mut stmt = self.conn().prepare(
            "SELECT id, mime, width, height, data FROM images WHERE page_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([page_id], |row| {
            Ok(StoredImage {
                id: row.get(0)?,
                mime: row.get(1)?,
                width: row.get(2)?,
                height: row.get(3)?,
                data: row.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }
}
