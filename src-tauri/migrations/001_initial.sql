CREATE TABLE notebooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_key TEXT NOT NULL,
  default_code_lang TEXT NOT NULL DEFAULT 'cpp',
  rule_spacing REAL NOT NULL DEFAULT 28,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sections (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sort_key TEXT NOT NULL,
  template TEXT,
  doc_json TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE ink_words (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  size_level INTEGER NOT NULL,
  color INTEGER NOT NULL,
  width REAL NOT NULL,
  height REAL NOT NULL,
  baseline REAL NOT NULL,
  strokes BLOB NOT NULL,
  raw_strokes BLOB NOT NULL,
  recognized_text TEXT
);

CREATE TABLE sketches (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  anchor_block TEXT NOT NULL,
  height_lines INTEGER NOT NULL,
  strokes BLOB NOT NULL
);

CREATE TABLE headings (
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL,
  level INTEGER NOT NULL,
  text TEXT,
  position INTEGER NOT NULL,
  PRIMARY KEY (page_id, block_id)
);

CREATE TABLE page_links (
  from_page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  to_page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  PRIMARY KEY (from_page, to_page)
);

CREATE TABLE page_versions (
  id INTEGER PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL,
  snapshot BLOB NOT NULL
);

CREATE TABLE drafts (
  page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
  strokes BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  doc_json TEXT NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE VIRTUAL TABLE page_fts USING fts5(
  page_id UNINDEXED,
  title,
  body,
  code,
  ink_text,
  callouts,
  tokenize = 'unicode61'
);

CREATE INDEX idx_sections_notebook ON sections(notebook_id, sort_key);
CREATE INDEX idx_pages_section ON pages(section_id, sort_key) WHERE deleted_at IS NULL;
CREATE INDEX idx_ink_page ON ink_words(page_id);
CREATE INDEX idx_sketch_page ON sketches(page_id);
CREATE INDEX idx_versions_page ON page_versions(page_id, created_at);

INSERT INTO templates (id, name, doc_json) VALUES
  (
    'blank',
    'Blank',
    '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000101","level":1}}]}'
  ),
  (
    'algorithm',
    'Algorithm topic',
    '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000201","level":2},"content":[{"type":"text","text":"Intuition"}]},{"type":"callout","attrs":{"id":"01J00000000000000000000202","kind":"key"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000203","level":1},"content":[{"type":"text","text":"Core invariant"}]}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000204","level":2},"content":[{"type":"text","text":"Implementation"}]},{"type":"codeBlock","attrs":{"id":"01J00000000000000000000205","language":"cpp","collapsed":false}},{"type":"callout","attrs":{"id":"01J00000000000000000000206","kind":"complexity"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000207","level":1},"content":[{"type":"text","text":"Time: O(...) Space: O(...)"}]}]},{"type":"callout","attrs":{"id":"01J00000000000000000000208","kind":"edge"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000209","level":1},"content":[{"type":"text","text":"Edge cases"}]}]},{"type":"toggle","attrs":{"id":"01J00000000000000000000210","open":false,"summary":"Dry run and test cases"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000211","level":1}}]}]}'
  ),
  (
    'rust-concept',
    'Rust concept',
    '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000301","level":2},"content":[{"type":"text","text":"Concept"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000302","level":1}},{"type":"codeBlock","attrs":{"id":"01J00000000000000000000303","language":"rust","collapsed":false}},{"type":"callout","attrs":{"id":"01J00000000000000000000304","kind":"key"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000305","level":1},"content":[{"type":"text","text":"Ownership and lifetime rule"}]}]},{"type":"callout","attrs":{"id":"01J00000000000000000000306","kind":"mistake"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000307","level":1},"content":[{"type":"text","text":"Common compiler pitfall"}]}]},{"type":"toggle","attrs":{"id":"01J00000000000000000000308","open":false,"summary":"Examples and notes"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000309","level":1}}]}]}'
  ),
  (
    'system-design',
    'System design',
    '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000401","level":2},"content":[{"type":"text","text":"Requirements and scale"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000402","level":1}},{"type":"paragraph","attrs":{"id":"01J00000000000000000000403","level":2},"content":[{"type":"text","text":"Architecture"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000404","level":1}},{"type":"callout","attrs":{"id":"01J00000000000000000000405","kind":"note"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000406","level":1},"content":[{"type":"text","text":"Trade-offs and bottlenecks"}]}]},{"type":"toggle","attrs":{"id":"01J00000000000000000000407","open":false,"summary":"Deep dive"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000408","level":1}}]}]}'
  );
