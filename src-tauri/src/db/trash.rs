use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::time::{now_unix_ms, MS_PER_DAY};
use crate::db::Database;
use crate::error::BackendError;

const RETENTION_DAYS: i64 = 30;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedPage {
    pub id: String,
    pub title: String,
    pub notebook_name: String,
    pub section_name: String,
    pub deleted_at: i64,
    pub days_left: i64,
}

fn days_left_at(deleted_at: i64, now_ms: i64) -> i64 {
    let remaining_ms = deleted_at
        .saturating_add(RETENTION_DAYS * MS_PER_DAY)
        .saturating_sub(now_ms);
    if remaining_ms <= 0 {
        return 0;
    }
    (remaining_ms + MS_PER_DAY - 1) / MS_PER_DAY
}

impl Database {
    pub fn list_trash(&self) -> Result<Vec<TrashedPage>, BackendError> {
        self.list_trash_at(now_unix_ms())
    }

    pub fn list_trash_at(&self, now_ms: i64) -> Result<Vec<TrashedPage>, BackendError> {
        let mut stmt = self.conn().prepare(
            "SELECT p.id, p.title, n.name, s.name, p.deleted_at
             FROM pages p
             JOIN sections s ON s.id = p.section_id
             JOIN notebooks n ON n.id = s.notebook_id
             WHERE p.deleted_at IS NOT NULL
             ORDER BY p.deleted_at DESC, p.updated_at DESC",
        )?;
        let rows = stmt.query_map(params![], |row| {
            let deleted_at: i64 = row.get(4)?;
            Ok(TrashedPage {
                id: row.get(0)?,
                title: row.get(1)?,
                notebook_name: row.get(2)?,
                section_name: row.get(3)?,
                deleted_at,
                days_left: days_left_at(deleted_at, now_ms),
            })
        })?;
        let mut pages = Vec::new();
        for row in rows {
            pages.push(row?);
        }
        Ok(pages)
    }
}
