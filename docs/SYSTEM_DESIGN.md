# Sumi — System Design

Companion to `PRD.md` (what to build) and `TECH_STACK.md` (which libraries). This document defines **how the system is built**: components, data flow, algorithms, storage and testing. Requirement IDs (for example `WS-06`) refer to the PRD.

---

## 1. Architecture overview

```mermaid
flowchart LR
  subgraph HW[Hardware]
    PEN[HS64 pen + tablet keys]
    KB[Keyboard + touchpad]
  end

  subgraph WV[WebView2 renderer process]
    IR[Input Router]
    STRIP[Writing Strip<br/>WebGPU canvas]
    DRAW[Free-draw Overlay<br/>WebGPU canvas]
    ED[Page Editor<br/>Tiptap + CodeMirror]
    STORES[Zustand stores<br/>mode · size · ink cache]
    WASM[ink-core<br/>WASM]
  end

  subgraph CORE[Tauri core process · Rust]
    CMD[IPC commands]
    REPO[Repository layer]
    DB[(SQLite<br/>sumi.db)]
    JOBS[Background jobs<br/>backup · versions · recognition · FTS]
    NATIVE[ink-core<br/>native]
  end

  PEN --> IR
  KB --> IR
  IR --> STRIP
  IR --> DRAW
  IR --> ED
  STRIP --> WASM
  DRAW --> WASM
  WASM --> ED
  ED --> STORES
  STORES --> CMD
  CMD --> REPO --> DB
  JOBS --> DB
  JOBS --> NATIVE
```

**Key decisions**

| Decision                                                | Reason                                                                             |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ink-core runs as WASM inside the renderer               | Normalization happens with no IPC round trip, so commits finish in ≤ 30 ms (NF-02) |
| The same ink-core crate also builds natively            | The backend reuses it for export rendering, re-normalization and recognition prep  |
| Live ink on WebGPU canvases, committed ink as SVG paths | Lowest latency while writing; crisp, cheap, GPU-rasterized output once committed   |
| SQLite is the single source of truth                    | Crash-safe transactions, FTS5 search, one file to back up                          |
| One central Input Router                                | One place enforces "the pen never clicks UI" (IN-01)                               |

---

## 2. Process model

| Process              | Owns                                                              | Talks to                                        |
| -------------------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| Tauri core (Rust)    | Window, menus, IPC commands, SQLite, background jobs, file system | Renderer via Tauri IPC (`invoke` + events)      |
| WebView2 renderer    | All UI, input handling, editor, WASM ink-core, WebGPU rendering   | Core via `invoke`                               |
| WebView2 GPU process | Compositing, WebGPU, rasterization                                | Managed by WebView2; forced onto the NVIDIA GPU |

GPU selection: WebView2 starts with `--force_high_performance_gpu` (via Tauri's `additionalBrowserArgs`). On start-up the renderer calls `navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })`, reads the adapter info, and shows a warning banner if it is not the NVIDIA card (NF-06).

---

## 3. Repository layout

```text
sumi/
  AGENTS.md
  CLAUDE.md
  PROGRESS.md
  SKILLS_SETUP.md
  .agents/
    rules/
    skills/
  Cargo.toml
  package.json
  pnpm-workspace.yaml
  docs/
    PRD.md
    SYSTEM_DESIGN.md
    TECH_STACK.md
    DESIGN.md
  crates/
    ink-core/
      src/
        lib.rs
        types.rs
        smooth.rs
        gesture.rs
        layout.rs
        normalize.rs
        shape.rs
        tessellate.rs
        codec.rs
        calibrate.rs
        wasm.rs
      examples/
        gen_fixtures.rs
      tests/
      benches/
      fixtures/
        handwriting/
        synthetic/
        fonts/hershey-simplex.jhf
  src-tauri/
    Cargo.toml
    tauri.conf.json
    capabilities/default.json
    migrations/
    src/
      main.rs
      lib.rs
      commands/
      db/
      jobs/
      recognition/
      export/
  app/
    index.html
    src/
      main.tsx
      app/
      input/
      strip/
      draw/
      editor/
        nodes/
        extensions/
      sidebar/
      palette/
      settings/
      stores/
      gpu/
      ipc/
      perf/
      dev/
    tests/
  e2e/
```

---

## 4. Frontend architecture

### 4.1 Modules

| Module    | Responsibility                                                                          |
| --------- | --------------------------------------------------------------------------------------- |
| `input/`  | Input Router: classifies every pointer and key event and dispatches it                  |
| `strip/`  | Writing strip UI, live stroke capture, commit triggers, draft autosave                  |
| `draw/`   | Free-draw overlay, sketch-region creation, shape assist, lasso                          |
| `gpu/`    | WebGPU device, stroke pipeline, triangle-strip buffers, frame loop                      |
| `editor/` | Tiptap editor, custom nodes, keymap, paste handling                                     |
| `stores/` | Zustand stores: `modeStore`, `sizeStore`, `inkStore`, `pageStore`, `settingsStore`      |
| `ipc/`    | Typed wrappers around Tauri commands                                                    |
| `perf/`   | Frame-time and latency instrumentation, `Ctrl+Shift+F12` overlay                        |
| `dev/`    | Dev-only pages: pen event inspector and fixture recorder (excluded from release builds) |

### 4.2 Input Router

Every `pointerdown/move/up`, `keydown/keyup` and `wheel` event goes through one router that is attached at the window level, in the capture phase.

| Event                                                      | Condition          | Route                                                 |
| ---------------------------------------------------------- | ------------------ | ----------------------------------------------------- |
| Pointer, `pointerType = 'pen'`, `buttons & 1`, no modifier | mode = write       | Writing strip capture                                 |
| Pointer, pen, `buttons & 1`                                | mode = free-draw   | Free-draw capture                                     |
| Pointer, pen, `buttons & 2` held (or `F13` held)           | any                | Lasso selection                                       |
| Pointer, pen, `Alt` held, or mode = eraser                 | any                | Stroke eraser                                         |
| Pointer, pen, hover (`buttons = 0`)                        | any                | Hover-dot update only                                 |
| Pointer, `mouse` or `touch`                                | any                | Default browser handling (editor, UI)                 |
| Pointer, `mouse`, pressed inside the strip                 | any                | Default + raise the "pen not detected" banner (IN-06) |
| Key                                                        | matches the keymap | Command dispatch                                      |
| Key                                                        | none               | Editor default                                        |

For pen events the router always calls `preventDefault()` and `stopPropagation()`, and the strip and overlay elements set `touch-action: none` and `user-select: none`. This is what guarantees IN-01. A `contextmenu` event caused by the pen is always suppressed.

Pen samples: each `pointermove` reads `getCoalescedEvents()` for every sample and `getPredictedEvents()` for the predicted tail.

### 4.3 Stores

| Store           | State                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modeStore`     | `mode: 'write' \| 'draw' \| 'erase'`, `lassoActive`, `fullPage`, `sidebarOpen`                                                                                      |
| `sizeStore`     | `level: 0..3`, `color: 0..3`                                                                                                                                        |
| `inkStore`      | `Map<inkId, InkWordData>` and `Map<sketchId, SketchData>` for the open page; never evicted while the page is open, so undo can always restore; freed on page switch |
| `pageStore`     | Current page id, dirty flags, save queue state                                                                                                                      |
| `settingsStore` | Calibration, rule spacing, pause ms, stroke widths, keymap                                                                                                          |

---

## 5. ink-core (Rust)

### 5.1 Types

```rust
pub struct Point {
    pub x: f32,
    pub y: f32,
    pub t: f32,
}

pub struct Stroke {
    pub points: Vec<Point>,
}

pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

pub enum SizeLevel {
    Small,
    Body,
    SubHeading,
    Heading,
}

pub struct Calibration {
    pub x_height: f32,
    pub slant_deg: f32,
    pub word_gap: f32,
    pub samples: u32,
}

pub struct LayoutParams {
    pub rule_spacing: f32,
    pub level: SizeLevel,
    pub stroke_width: f32,
    pub slant_correction: bool,
}

pub struct InkWord {
    pub strokes: Vec<Stroke>,
    pub raw_strokes: Vec<Stroke>,
    pub width: f32,
    pub height: f32,
    pub baseline: f32,
}

pub enum CommitResult {
    Words(Vec<InkWord>),
    ScratchOut { hit_rect: Rect },
    Empty,
}

pub enum ShapeKind {
    Line,
    Arrow,
    Rect,
    Ellipse,
}
```

### 5.2 Public API (exported to WASM with `wasm-bindgen`)

| Function                            | Input                                  | Output                                    |
| ----------------------------------- | -------------------------------------- | ----------------------------------------- |
| `normalize_line`                    | strokes, `Calibration`, `LayoutParams` | `CommitResult`                            |
| `detect_shape`                      | one stroke, hold duration              | `Option<(ShapeKind, Stroke)>`             |
| `tessellate`                        | strokes, width                         | `Vec<f32>` triangle-strip vertices (live) |
| `outline_path`                      | strokes, width                         | SVG path string (committed)               |
| `encode_strokes` / `decode_strokes` | strokes ↔ bytes                        | compact binary (§5.5)                     |
| `update_calibration`                | `Calibration`, measured line           | new `Calibration`                         |
| `hit_test`                          | strokes, point, radius                 | indices of touched strokes (eraser)       |
| `lasso_select`                      | strokes, polygon                       | selected indices                          |

Data crosses the WASM boundary as flat `Float32Array` buffers (`x, y, t` triplets with stroke offsets) to avoid per-point allocation.

### 5.3 Normalization pipeline (`normalize_line`)

1. **Smooth.** Remove points closer than 0.5 px to the previous one. Apply Catmull-Rom resampling at about 1.5 px spacing. Keep the raw strokes.
2. **Scratch-out check.** If the line is one stroke with ≥ 4 direction reversals along x, inside a bounding box whose height is < 1.5 × its x-height estimate, and it overlaps committed ink words, return `ScratchOut`.
3. **Core zone.** Build a horizontal projection histogram (ink length per 1 px row). Rows above 40% of the peak form the core band. The bottom edge of the band is the baseline and its height is `h_measured`. Blend with the prior: if the band is implausible (band < 0.4 × or > 2.5 × the calibrated x-height in strip units), use the calibrated x-height and set the baseline from the median of stroke bottoms. Fallback: median stroke height × 0.6.
4. **Slant.** Take segments within ±35° of vertical, compute the length-weighted mean angle, blend 70/30 with the calibrated slant, clamp to ±15°, and shear around the baseline.
5. **Word split.** Project stroke groups onto x (strokes whose x-extents overlap belong together). A gap > `word_gap` (calibrated; default 0.6 × `h_measured`) starts a new word. A forced break from `Space` is passed in as an extra split index.
6. **Scale.** `s = (k_level × rule_spacing) / h_measured`, where `k_level` = 0.35 / 0.45 / 0.75 / 1.15. One `s` applies to the whole line.
7. **Place.** Translate each word so its baseline is at y = 0, with its own left edge at x = 0. Record `width`, `height` and `baseline`.
8. **Width.** Output geometry only. Stroke width comes from `LayoutParams.stroke_width` at render time and is never multiplied by `s` (WS-07).

Calibration update after each commit: an exponential moving average with α = 0.1 on x-height, slant and median word gap, measured in strip units.

### 5.4 Shape assist (`detect_shape`)

Triggered when the pen is held still (< 2 px movement) for ≥ 400 ms at the end of a stroke.

| Shape   | Test                                                                                                        |
| ------- | ----------------------------------------------------------------------------------------------------------- |
| Line    | Max deviation from the chord < 6% of the chord length                                                       |
| Arrow   | A line plus a short V-shaped tail at the end (two segments at 20–60° to the chord)                          |
| Rect    | Closed (end within 10% of the perimeter from the start); 4 corners found by Douglas-Peucker; angles 70–110° |
| Ellipse | Closed; the fitted ellipse's residual < 8% of the mean radius                                               |

On a match the stroke is replaced by the ideal shape, resampled into points.

### 5.5 Stroke codec

Per stroke: a point count (varint), then the first point as `i32` × 10, then deltas as zigzag varints of `(Δx × 10, Δy × 10)`. Timestamps are dropped after commit. The whole blob is compressed with DEFLATE via `miniz_oxide` (pure Rust, so it works in WASM and natively). The same codec is used in WASM and natively.

### 5.6 Tessellation

`lyon` stroke tessellation with round caps and round joins at a fixed width. Live strokes use incremental tessellation: only the new tail segment is appended to the GPU vertex buffer each frame. Committed words use `outline_path`, a filled SVG path of the stroke outline, cached on the node.

---

## 6. Rendering pipeline

| Surface             | Technology                                                              | Update model                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Writing strip       | WebGPU canvas, `alphaMode: 'premultiplied'`                             | `requestAnimationFrame` loop. Append-only vertex buffer; one draw call per frame; predicted tail drawn in a separate small buffer and cleared each frame |
| Free-draw overlay   | WebGPU canvas over the page viewport                                    | Same as the strip. On pen-up the stroke is committed to its sketch or anchor and handed to SVG                                                           |
| Committed ink words | Inline `<svg>` per ink word, a `<path d>` from `outline_path`           | Rendered once; Chromium rasterizes on the GPU                                                                                                            |
| Sketch regions      | One `<svg>` per region, one `<path>` per stroke                         | Rendered when the region changes                                                                                                                         |
| Anchored strokes    | Absolutely positioned `<svg>` inside the anchor block's node view       | Moves with its block                                                                                                                                     |
| Long pages          | `content-visibility: auto` + `contain-intrinsic-size` on block wrappers | Off-screen blocks skip layout and paint                                                                                                                  |

Frame budget per rAF tick in the strip: ≤ 4 ms of JS. Allocation-free paths: pre-allocated typed arrays, grown in powers of 2.

---

## 7. Editor document model (Tiptap / ProseMirror)

| Node        | Kind                        | Attributes                                                    |
| ----------- | --------------------------- | ------------------------------------------------------------- |
| `doc`       | top                         | —                                                             |
| `paragraph` | block                       | `id`, `level` (0–3)                                           |
| `text`      | inline                      | marks: `bold`, `underline`                                    |
| `inkWord`   | inline atom                 | `id`, `level`, `color`, `w`, `h`, `baseline`                  |
| `codeBlock` | block, CodeMirror node view | `id`, `language`, `collapsed`                                 |
| `sketch`    | block atom                  | `id`, `heightLines`                                           |
| `callout`   | block, content `block+`     | `id`, `kind` (`key`, `complexity`, `edge`, `mistake`, `note`) |
| `toggle`    | block, content `block+`     | `id`, `open`, `summary`                                       |
| `divider`   | block atom                  | `id`                                                          |

- Every block has a stable `id` (ULID), used by anchors, headings and links.
- `inkWord` and `sketch` nodes carry only ids and metrics. The stroke data lives in `inkStore` and the database.
- Heading-level paragraphs (`level` 2 or 3) feed the `headings` table and the TOC.
- Page links are a `pageLink` mark with an `href` of `sumi://page/<id>`.

### Undo and redo

The ProseMirror history plugin covers every document change, including ink insertion, deletion and resizing (resizing is an attribute change). Ink data is never deleted from `inkStore` while its page is open, so undo can always restore it. Free-draw strokes are added through a ProseMirror transaction that updates a `sketch` node's `rev` attribute, so they are undoable through the same history. `Ctrl+Z` / `Ctrl+Shift+Z` map to history undo/redo.

---

## 8. Key data flows

### 8.1 Commit a handwritten line

```mermaid
sequenceDiagram
  participant P as Pen
  participant IR as Input Router
  participant S as Writing Strip
  participant W as ink-core (WASM)
  participant E as Editor
  participant Q as Save Queue
  participant C as Core (Rust)
  participant D as SQLite

  P->>IR: pointer events (pen)
  IR->>S: samples (coalesced + predicted)
  S->>S: live render on WebGPU, draft autosave every 200 ms
  S->>W: pause / Enter → normalize_line(strokes, calibration, params)
  W-->>S: CommitResult::Words
  S->>E: insert inkWord nodes at caret (one transaction)
  E->>Q: page dirty
  Q->>C: save_page(doc_json, ink upserts, removed ids)
  C->>D: BEGIN … COMMIT
  C-->>Q: rev
  S->>S: clear strip, delete draft
```

Target: pause detected → words visible ≤ 30 ms. The save happens after the words are visible; it is debounced 300 ms and must never block input.

### 8.2 Free-draw

1. `Ctrl+T` → `modeStore.mode = 'draw'`; the strip hides; the overlay becomes active.
2. On pen-down: find the target. If the point is over a block, the stroke anchors to that block. If it is below the last block or in a gap, the stroke goes to the sketch region at the caret, which is created if needed.
3. Live rendering on the overlay. On pen-up: run `detect_shape` if the end hold was detected, convert to sketch-local coordinates, and append to the sketch through a transaction. The region grows to `ceil(maxY / rule_spacing)` lines.
4. Save through the same queue.

### 8.3 Open a page

`get_page(id)` returns `doc_json` and all `ink_words` / `sketches` blobs for the page. These are decoded in WASM (batch), `outline_path` is computed for each word, and `inkStore` is filled before the editor mounts. Target ≤ 100 ms for 500 words (NF-03).

---

## 9. Persistence (Tauri core)

### 9.1 IPC commands

| Command                                              | Args                                                                                       | Returns                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `list_tree`                                          | —                                                                                          | notebooks → sections → pages (ids, names, sort keys) |
| `create_notebook` / `create_section` / `create_page` | parent id, name, template?                                                                 | id                                                   |
| `rename_node`                                        | kind, id, name                                                                             | —                                                    |
| `move_node`                                          | kind, id, new parent, sort key                                                             | —                                                    |
| `trash_page` / `restore_page` / `purge_trash`        | id                                                                                         | —                                                    |
| `get_page`                                           | id                                                                                         | `doc_json`, ink blobs, sketch blobs, rev             |
| `save_page`                                          | id, base rev, doc_json, ink upserts, ink deletes, sketch upserts, sketch deletes, headings | new rev                                              |
| `save_draft` / `get_draft` / `clear_draft`           | page id, strokes blob                                                                      | —                                                    |
| `checkpoint`                                         | page id, label                                                                             | version id                                           |
| `list_versions` / `restore_version`                  | page id / version id                                                                       | —                                                    |
| `search`                                             | query, filters                                                                             | hits (page, snippet, block id)                       |
| `get_settings` / `set_setting`                       | key, value                                                                                 | —                                                    |
| `export_page` / `export_notebook`                    | id, format, target dir                                                                     | path                                                 |

`save_page` applies everything in one transaction and rejects a stale `base rev`. The frontend keeps a single save queue per page, so conflicts can only come from bugs, and they are logged.

### 9.2 Schema

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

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
```

- Ids are ULIDs (sortable, generated client-side).
- `sort_key` uses fractional indexing strings, so a reorder touches one row.
- Snapshot blob = DEFLATE(JSON of `doc_json` + referenced ink and sketch rows).

### 9.3 Background jobs (Rust, `tokio` tasks)

| Job              | Trigger                                                     | Action                                                                            |
| ---------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Backup           | App start if the last backup is > 24 h old, then every 24 h | SQLite online backup API → `backups\sumi-YYYY-MM-DD.db`; keep 14                  |
| Versions         | Page leave; every 5 min of edits; `Ctrl+S`                  | Insert a snapshot; prune to 50 per page (labelled checkpoints are kept)           |
| Trash purge      | App start                                                   | Delete pages with `deleted_at` older than 30 days                                 |
| FTS update       | After each `save_page` (debounced 2 s)                      | Rebuild the page's FTS row from typed text, code, callouts, recognized ink        |
| Recognition (P5) | After ink upserts                                           | Queue ink words with `recognized_text IS NULL`; recognize; update the row and FTS |
| Integrity        | App start                                                   | `PRAGMA quick_check`; on failure, offer to restore the latest backup              |

### 9.4 Recognition (Phase 5)

The `windows` crate calls the WinRT inking APIs: build `InkStroke`s from decoded points with `InkStrokeBuilder`, add them to an `InkStrokeContainer`, and call `InkRecognizerContainer::RecognizeAsync`. The top candidate is stored. This runs on a dedicated thread with COM initialized as STA. **Phase 5 starts with a spike to confirm this works from an unpackaged desktop process.** If it does not, search covers typed text and code only, and recognition is parked.

---

## 10. Keymap system

- Keymap = a JSON map of `command id → key chord`, stored in `settings`, with defaults shipped in `app/src/app/keymap.default.json`.
- One command registry (`id`, `title`, `run(ctx)`, `when(ctx)`) feeds the dispatcher, the command palette and the hold-`Ctrl` cheat sheet, so these never drift apart.
- Tablet keys arrive as normal keyboard events (`Ctrl+]`, `Ctrl+[`, `Ctrl+T`, `F11`) and need no special handling.
- `Ctrl+Q` is bound to the quick switcher, and the default window quit accelerator is removed.

---

## 11. Performance design

| Target (PRD)             | Technique                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NF-01 next-frame ink     | WebGPU, coalesced + predicted events, incremental tessellation, no React re-render on pointer move (strip and overlay are imperative, outside React state) |
| NF-02 commit ≤ 30 ms     | WASM normalization; one ProseMirror transaction; the save is async and debounced                                                                           |
| NF-03 page open ≤ 100 ms | Batched WASM decode; SVG paths built once; `content-visibility`                                                                                            |
| NF-04 smooth scroll      | Compositor-only scrolling; no scroll listeners doing layout; sidebar virtualized                                                                           |
| NF-05 ≤ 300 MB           | Ink in compact typed arrays; per-page ink caches freed on page switch (session undo keeps only the current page's ink)                                     |

Instrumentation (`perf/`): pen-event-to-present latency via `performance.now()` at event time vs the next rAF; commit duration; long-task observer; FPS. The overlay (`Ctrl+Shift+F12`) shows p50/p95 values.

---

## 12. Resilience and security

| Area                 | Design                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Crash during writing | Strip draft saved every 200 ms; restored into the strip on next open                                                       |
| Crash during save    | Single transaction per save; WAL mode                                                                                      |
| Corrupt database     | `quick_check` at start; restore from backups                                                                               |
| Tauri permissions    | Capabilities allow only: app commands, dialog (folder picker), the scoped notes folder. No shell, no HTTP, no arbitrary fs |
| CSP                  | `default-src 'self'`; `wasm-unsafe-eval` for WASM; no remote origins                                                       |
| Network              | None. The app works fully offline                                                                                          |

---

## 13. Testing strategy

| Layer             | Tooling                                                                                                | What                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| ink-core unit     | `cargo test`                                                                                           | Each pipeline stage; codec round-trip; shape detection cases                                              |
| ink-core fixtures | `fixtures/synthetic/*.json` (generated) and `fixtures/handwriting/*.json` (real, recorded by the user) | Normalized x-height within ±10% across all lines; word counts match labels; no stroke width scaling       |
| ink-core property | `proptest`                                                                                             | Codec round-trip; normalization never produces NaN or empty words from non-empty input                    |
| ink-core perf     | `criterion`                                                                                            | `normalize_line` for a 12-word line < 5 ms native                                                         |
| Backend           | `cargo test` with a temp DB                                                                            | Migrations, save transaction, stale rev rejection, backup, trash purge                                    |
| Frontend unit     | Vitest                                                                                                 | Input Router routing table, keymap dispatch, Tiptap schema and commands                                   |
| End-to-end        | WebdriverIO + `tauri-driver`                                                                           | Create notebook/page, type, paste code, simulated pen events through the strip, persistence after restart |
| Manual gate       | Phase checklists in the PRD                                                                            | Real HS64 checks every phase                                                                              |

**Synthetic fixtures.** `cargo run -p ink-core --example gen_fixtures` renders sample sentences with the public-domain Hershey Simplex single-stroke font, then applies random scale (0.6–2.0×), slant (−12° to +15°), baseline wobble, per-point jitter (±0.8 px) and uneven word gaps (0.5–1.6× the mean). It writes labelled fixtures with a fixed seed so the tests are reproducible.

**Fixture recorder.** A dev-only page (`app/src/dev/`) captures real pen lines in the strip and saves them in the fixture format, with the typed label the user enters.

**Simulated pen input.** Frontend and E2E tests dispatch `PointerEvent`s with `pointerType: 'pen'`, `buttons`, `pressure` and multi-sample moves, so every pen path is tested without hardware. The IN-01 test asserts that pen events over buttons, the sidebar and the editor never click, focus or move the caret.

Fixture format:

```json
{
  "id": "line-07",
  "text": "pivot goes to its final index",
  "level": "Body",
  "strokes": [[[412.5, 880.0, 0], [413.1, 878.4, 4.2]], [[430.0, 872.3, 310.8]]]
}
```
