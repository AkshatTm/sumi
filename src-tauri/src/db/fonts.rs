use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::time::now_unix_ms;
use crate::db::Database;
use crate::error::BackendError;

pub const PAGE_FONTS: [&str; 10] = [
    "Inter",
    "Baskerville Old Face",
    "Poppins",
    "Roboto",
    "Manrope",
    "DM Sans",
    "IBM Plex Sans",
    "Lora",
    "Source Serif 4",
    "SF Pro Display",
];

pub const CODE_FONTS: [&str; 2] = ["Cascadia Code", "JetBrains Mono"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookFonts {
    pub font_family: String,
    pub code_font: String,
}

fn validate_choice(label: &str, value: &str, allowed: &[&str]) -> Result<(), BackendError> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(BackendError::InvalidInput(format!(
            "unknown {label}: {value}"
        )))
    }
}

impl Database {
    pub fn get_notebook_fonts(&self, notebook_id: String) -> Result<NotebookFonts, BackendError> {
        let mut stmt = self
            .conn()
            .prepare("SELECT font_family, code_font FROM notebooks WHERE id = ?1")?;
        let mut rows = stmt.query(params![notebook_id])?;
        match rows.next()? {
            Some(row) => Ok(NotebookFonts {
                font_family: row.get(0)?,
                code_font: row.get(1)?,
            }),
            None => Err(BackendError::NotFound(format!("notebook {notebook_id}"))),
        }
    }

    pub fn set_notebook_fonts(
        &self,
        notebook_id: String,
        font_family: String,
        code_font: String,
    ) -> Result<NotebookFonts, BackendError> {
        validate_choice("page font", &font_family, &PAGE_FONTS)?;
        validate_choice("code font", &code_font, &CODE_FONTS)?;
        let changed = self.conn().execute(
            "UPDATE notebooks SET font_family = ?1, code_font = ?2, updated_at = ?3 WHERE id = ?4",
            params![font_family, code_font, now_unix_ms(), notebook_id],
        )?;
        if changed == 0 {
            return Err(BackendError::NotFound(format!("notebook {notebook_id}")));
        }
        Ok(NotebookFonts {
            font_family,
            code_font,
        })
    }
}
