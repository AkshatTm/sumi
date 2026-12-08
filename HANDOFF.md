# Sumi — Handoff

## Project and repo

- Sumi (墨), renamed from Inkwell (`dev.akshat.sumi`, `sumi.db`, `sumi://page/<id>`, `@sumi/ink-core`, `sumi.exe`).
- Workspace: `c:\Users\Lenovo\AKSHAT\PROJECTS\PROMPT BASED\InkWell`
- GitHub (private): https://github.com/AkshatTm/sumi

## Git state

- Current branch: `phase/p5-find-everything`
- Latest commit: `042425e` (`P5: add windows inking dep and Phase 5 search/link/recognition contracts [RC-01, NV-06, NV-07]`), pushed to `origin`. Branched from `main` at `0229500` (`P4: merge phase/p4-free-draw`).
- Tags on `main` and `origin`: `p0-done`, `p1-done`, `p2-done`, `p3-done`, `p4-done` (CI green on `windows-latest`).
- Phase 5 implementation changes are uncommitted in the working tree (listed below).

## Completed and merged (P0–P4)

- **Step 0**: Renamed Inkwell to Sumi across docs, config and packages. Created `.gitignore`, `.gitattributes`, `.editorconfig`, `LICENSE`, `README.md`, `.github/workflows/ci.yml`. Pushed to GitHub.
- **P0 (`p0-done`)**: `crates/ink-core` (`types`, `tessellate`, `codec`, `wasm`), Hershey Simplex font and 20 synthetic fixtures (`crates/ink-core/fixtures/synthetic/line-01.json` to `line-20.json`), Tauri 2 shell (`--force_high_performance_gpu`, tracing to `%APPDATA%\Sumi\logs`, `get_runtime_info`, `save_fixture_line`), `InputRouter` (`IN-01`), WebGPU `InkRenderer` with Canvas 2D fallback, `PerfOverlay`, `PenTestPage`, `FixtureRecorder`.
- **P1 (`p1-done`)**: `001_initial.sql` (12 tables including `page_fts`, 5 indexes, 4 seeded templates), WAL and `PRAGMA quick_check`, 26 IPC commands, transactional `save_page` (`BEGIN IMMEDIATE` and stale `base_rev`), drafts, checkpoints, 30-day trash purge, 14-copy rotating online backups, child-process `abort()` crash test, 1,000-page load under 100 ms, `SaveQueue`, virtualized resizable `Sidebar`, centered 760 px ruled `RegisterPage`, `Ctrl+Q` never quits.
- **P2 (`p2-done`)**: Template CRUD with recursive ULID instantiation, Tiptap 3 (`SumiParagraph` levels `0..3`, CodeMirror 6 `CodeBlockNode` with 8 languages and collapse above 25 lines, `Callout`, `Toggle`, `Divider`, `Sketch`, `UniqueBlockId`), `highlight.js` and VS Code paste detection, `keymap.default.json`, central `COMMAND_REGISTRY`, `cmdk` `CommandPalette`, hold-`Ctrl` `CheatSheet`, `TemplatePicker`.
- **P3 (`p3-done`)**: `ink-core` normalization (`smooth.rs`, `gesture.rs`, `layout.rs`, `calibrate.rs`, `normalize.rs`) with 6 WASM bindings, 20 synthetic fixtures (±10% x-height, exact word count), native normalize under 5 ms, 500-word open under 100 ms, `WritingStrip`, inline SVG `InkWordNode`, 200 ms draft autosave and restore, scratch-out, 3-line `CalibrationModal`, eraser, lasso, `Alt+1..4` colors, `Ctrl+J` and `Space` join/split.
- **P4 (`p4-done`, `0229500`)**: `ink-core` `shape.rs` (`Line`, `Arrow`, `Rect`, `Ellipse`) and `detect_shape_wasm`, `FreeDrawOverlay` (`Ctrl+T`/`Esc`, amber hover dot, 400 ms shape assist with `Shift` bypass), `SketchView` (whole-rule growth, draw-only dashed border), block-anchored strokes, free-draw eraser and lasso move/copy/paste/delete with `Ctrl+Z` undo, transactional `sketches` save/load.

## Phase 5 (`phase/p5-find-everything`): in progress

The Phase 5 subagents hit a quota limit (RESOURCE_EXHAUSTED) part-way, so some items are unfinished.

### Committed (`042425e`)

- `PROGRESS.md` P5 plan
- `src-tauri/Cargo.toml` (`windows` 0.58 WinRT inking crate) and `Cargo.lock`
- `app/src/ipc/types.ts` (`SearchMatchField`, `SearchHit`, `BacklinkSummary`, `RecognitionStatus`)

### Backend files in the working tree (uncommitted)

- `src-tauri/src/recognition/mod.rs`: WinRT `InkRecognizerContainer`, `check_recognition_availability`, `recognize_strokes`, `recognize_blob`.
- `src-tauri/src/db/{mod.rs, models.rs, repo.rs}`: FTS5 `page_fts` indexing and search, `page_links` extraction, `list_backlinks`, `update_ink_recognized_text`, `list_pending_ink_words`, `count_pending_ink_words`, `apply_recognized_ink_batch`.
- `src-tauri/src/lib.rs`: declares `pub mod recognition;`.
- `src-tauri/tests/p5_tests.rs`: contains `recognition_spike`.
- Live WinRT spike (`cargo test -p sumi recognition_spike -- --nocapture`) passed on this machine: `available=true` (Microsoft English (US) and (Canada) Handwriting Recognizers). The raw fixture `'Quicksort Partition Invariant'` was recognized as `Recognized("Quicksort Partition Invariant")` and the normalized first word as `Recognized("Quicksort")`.
- `cargo test -p sumi` passed (4 `sumi_lib`, 14 `db_tests`, 1 `p5_tests`), with one compiler warning (unused `mut`, below).

### Frontend files in the working tree (uncommitted)

- New: `app/src/components/{QuickSwitcher.tsx, SearchModal.tsx, FindOnPageBar.tsx, TocModal.tsx, PageLinkModal.tsx, HistoryModal.tsx, pageCatalog.ts}`, `app/src/editor/extensions/{PageLinkMark.ts, FindHighlight.ts}`, `app/tests/findAndNavigate.test.tsx`.
- Modified: `app/src/App.tsx`, `app/src/app/{commands.ts, keymap.default.json}`, `app/src/editor/{SumiEditor.tsx, editor.css}`, `app/src/ipc/client.ts`, `app/src/page/RegisterPage.tsx`, `app/src/stores/{editorUiStore.ts, inkStore.ts, pageStore.ts}`.
- `pnpm --filter sumi build` (`tsc --noEmit && vite build`) passed (251 modules). `pnpm --filter sumi test`: 13 of 14 files and 74 of 75 tests passed.

### Remaining work to finish Phase 5

1. `src-tauri/src/db/repo.rs:683`: remove the unused `mut` on `let mut end_char` (compiler warning; will fail `clippy -D warnings`).
2. `src-tauri/src/commands.rs` and `src-tauri/src/lib.rs`: add and register the 4 Tauri commands `search`, `list_backlinks`, `get_recognition_status`, `trigger_recognition_now`. I did not find them registered in `lib.rs` `generate_handler!`.
3. `src-tauri/src/jobs.rs`: wire the background recognition loop (`spawn_blocking` calling `list_pending_ink_words`, then `recognition::recognize_blob`, then `apply_recognized_ink_batch`) and trigger it after `save_page`.
4. `src-tauri/tests/p5_tests.rs`: add tests for FTS5 (`title`, `body`, `code`, `callouts`, callout kind filter, punctuation-safe queries, trash exclusion), the PRD P5 gate (ink-only `"mergesort"` found with `SearchMatchField::Ink`), and `page_links`/`list_backlinks` on save and `restore_version`. Only `recognition_spike` exists today.
5. `app/tests/findAndNavigate.test.tsx` lines 821–832: fix the failing `DB-04` test (`'Periodic checkpoint'`). `App.tsx` registers `window.setInterval(..., 300_000)` on mount, before `vi.useFakeTimers()` is enabled at line 821, so advancing fake timers does not fire it.
6. Full verification: `pnpm wasm`, `pnpm --filter sumi build`, zero-comment audit, `pnpm exec biome check --write .`, `pnpm lint`, `pnpm test`, and a live UI check at `http://localhost:1420/`. Then update `PROGRESS.md` and `README.md`, commit, push `phase/p5-find-everything`, confirm GitHub Actions CI is green, merge to `main`, tag `p5-done`, and push `main` and the tag.

## Phase 6 (`phase/p6-polish-export`): not started

- Export a page to Markdown and SVG, and to PDF (`DB-07`)
- Settings screen and key rebinding (`NV-10`)
- Trash and Version History screens and polish
- Performance tuning and the Web design guidelines audit
- Final report at the top of `PROGRESS.md`
- Build the release installer with `pnpm build` and record its path
- Merge to `main`, tag `p6-done`, push

## Human checks

`H1` to `H13` are `PENDING` in `PROGRESS.md` (real HS64 pen, GPU feel, 20 real handwriting fixtures, force-quit durability, visual checks). Add `H14` for live handwritten-ink search in P5.

## Rules and gotchas for the next session

- Read `AGENTS.md`, `PROGRESS.md`, and `docs/PRD.md` first.
- No comments in source files (`//`, `/*`, `<!--`, `{/*`, `--`).
- Run `pnpm exec biome check --write .` before committing, including Markdown files, or CI lint fails.
- PowerShell 5.1: no `&&` or `||`; use `;` and `$LASTEXITCODE`.
- Wait about 6 seconds after `git push` before `gh run list --branch <branch> --limit 1`.
- `wasm-pack` flag order: `--dev`/`--target web --out-dir` before `crates/ink-core`, `--features wasm` after it.
- Useful commands: `pnpm wasm`, `pnpm --filter sumi build`, `pnpm lint`, `pnpm test`, `cargo test -p sumi recognition_spike -- --nocapture`.
- Failures that repeat three times go in `error.md` and `PROGRESS.md` Blockers.
