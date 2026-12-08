CREATE TABLE images (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_images_page ON images(page_id);

CREATE TABLE page_meta (
  page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
  starred INTEGER NOT NULL DEFAULT 0,
  zoom REAL
);
