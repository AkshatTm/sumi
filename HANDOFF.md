# Sumi — Handoff

## Project and repo

- Sumi (墨), renamed from Inkwell (`dev.akshat.sumi`, `sumi.db`, `sumi://page/<id>`, `@sumi/ink-core`, `sumi.exe`).
- Workspace: `c:\Users\Lenovo\AKSHAT\PROJECTS\PROMPT BASED\InkWell`
- GitHub (private): https://github.com/AkshatTm/sumi

## Git state

- `main` = `f88f288` (`P5: search, backlinks, recognition job, tests ...`), tagged `p5-done`, CI green, pushed.
- Tags on `main` and `origin`: `p0-done` to `p5-done`.
- Current branch: `phase/p6-polish-export` (from `f88f288`). P6 work in progress, see below.
## Completed and merged (P0–P4)

- **Step 0**: Renamed Inkwell to Sumi across docs, config and packages. Created `.gitignore`, `.gitattributes`, `.editorconfig`, `LICENSE`, `README.md`, `.github/workflows/ci.yml`. Pushed to GitHub.
- **P0 (`p0-done`)**: `crates/ink-core` (`types`, `tessellate`, `codec`, `wasm`), Hershey Simplex font and 20 synthetic fixtures (`crates/ink-core/fixtures/synthetic/line-01.json` to `line-20.json`), Tauri 2 shell (`--force_high_performance_gpu`, tracing to `%APPDATA%\Sumi\logs`, `get_runtime_info`, `save_fixture_line`), `InputRouter` (`IN-01`), WebGPU `InkRenderer` with Canvas 2D fallback, `PerfOverlay`, `PenTestPage`, `FixtureRecorder`.
- **P1 (`p1-done`)**: `001_initial.sql` (12 tables including `page_fts`, 5 indexes, 4 seeded templates), WAL and `PRAGMA quick_check`, 26 IPC commands, transactional `save_page` (`BEGIN IMMEDIATE` and stale `base_rev`), drafts, checkpoints, 30-day trash purge, 14-copy rotating online backups, child-process `abort()` crash test, 1,000-page load under 100 ms, `SaveQueue`, virtualized resizable `Sidebar`, centered 760 px ruled `RegisterPage`, `Ctrl+Q` never quits.
- **P2 (`p2-done`)**: Template CRUD with recursive ULID instantiation, Tiptap 3 (`SumiParagraph` levels `0..3`, CodeMirror 6 `CodeBlockNode` with 8 languages and collapse above 25 lines, `Callout`, `Toggle`, `Divider`, `Sketch`, `UniqueBlockId`), `highlight.js` and VS Code paste detection, `keymap.default.json`, central `COMMAND_REGISTRY`, `cmdk` `CommandPalette`, hold-`Ctrl` `CheatSheet`, `TemplatePicker`.
- **P3 (`p3-done`)**: `ink-core` normalization (`smooth.rs`, `gesture.rs`, `layout.rs`, `calibrate.rs`, `normalize.rs`) with 6 WASM bindings, 20 synthetic fixtures (±10% x-height, exact word count), native normalize under 5 ms, 500-word open under 100 ms, `WritingStrip`, inline SVG `InkWordNode`, 200 ms draft autosave and restore, scratch-out, 3-line `CalibrationModal`, eraser, lasso, `Alt+1..4` colors, `Ctrl+J` and `Space` join/split.
- **P4 (`p4-done`, `0229500`)**: `ink-core` `shape.rs` (`Line`, `Arrow`, `Rect`, `Ellipse`) and `detect_shape_wasm`, `FreeDrawOverlay` (`Ctrl+T`/`Esc`, amber hover dot, 400 ms shape assist with `Shift` bypass), `SketchView` (whole-rule growth, draw-only dashed border), block-anchored strokes, free-draw eraser and lasso move/copy/paste/delete with `Ctrl+Z` undo, transactional `sketches` save/load.

## Phase 5: done (`p5-done`)

FTS5 search (title/body/code/callouts/ink, callout-kind filter, punctuation-safe), backlinks, WinRT recognition background job (debounced after `save_page`, at startup, `trigger_recognition_now`), 4 new IPC commands, 20 `p5_tests` incl. the ink-only "mergesort" gate, fixed DB-04 periodic checkpoint test. Human check `H14` added.

## Phase 6 (`phase/p6-polish-export`): in progress

- Done in working tree (uncommitted until verified): `app/src/settings/keymapStore.ts`, `app/src/components/SettingsModal.tsx`, `app/tests/settings.test.tsx`, `settings.open` (`Ctrl+,`) in `commands.ts`/`keymap.default.json` (NV-10). `app/src/stores/screensStore.ts` and `App.tsx` wiring for Settings, Trash and Export screens.
- In progress: export (`src-tauri/src/export/**`, `ExportDialog.tsx`, `exportClient.ts`, `p6_export_tests.rs`; DB-07), trash/history (`TrashScreen.tsx`, `db/trash.rs`, `list_trash`, `HistoryModal.tsx` polish; DB-04/DB-05).
- Still to do: register export + `list_trash` commands in `lib.rs`; add `trash.open` / `export.open` commands to `commands.ts` (`openTrash`/`openExport` already in `App.tsx` context); full verification; web-design audit; PROGRESS/README; commit, CI, merge, tag `p6-done`; `pnpm build` release installer; final report.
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
