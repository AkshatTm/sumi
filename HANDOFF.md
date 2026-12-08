# Sumi — Handoff

## Project and repo

- Sumi, renamed from Inkwell (`dev.akshat.sumi`, `sumi.db`, `sumi://page/<id>`, `@sumi/ink-core`, `sumi.exe`).
- Workspace: `c:\Users\Lenovo\AKSHAT\PROJECTS\PROMPT BASED\InkWell`
- GitHub (private): https://github.com/AkshatTm/sumi

## Git state

- `main` = `980c2bd` (P6), tagged `p6-done`, CI green, pushed. Tags `p0-done` to `p6-done`.
- Current branch: `phase/p7-onenote-ux` (from `980c2bd`): `b1ea709` P7 spec (PRD §8.12, DESIGN.md rewrite, TECH_STACK), `ddb9364` deps (fontsource fonts, `@uiw/codemirror-theme-vscode`, `window-vibrancy` 0.6) + stubs `app/src/input/penCommands.ts`, `app/src/components/PenBar.tsx`.
## Completed and merged (P0–P4)

- **Step 0**: Renamed Inkwell to Sumi across docs, config and packages. Created `.gitignore`, `.gitattributes`, `.editorconfig`, `LICENSE`, `README.md`, `.github/workflows/ci.yml`. Pushed to GitHub.
- **P0 (`p0-done`)**: `crates/ink-core` (`types`, `tessellate`, `codec`, `wasm`), Hershey Simplex font and 20 synthetic fixtures (`crates/ink-core/fixtures/synthetic/line-01.json` to `line-20.json`), Tauri 2 shell (`--force_high_performance_gpu`, tracing to `%APPDATA%\Sumi\logs`, `get_runtime_info`, `save_fixture_line`), `InputRouter` (`IN-01`), WebGPU `InkRenderer` with Canvas 2D fallback, `PerfOverlay`, `PenTestPage`, `FixtureRecorder`.
- **P1 (`p1-done`)**: `001_initial.sql` (12 tables including `page_fts`, 5 indexes, 4 seeded templates), WAL and `PRAGMA quick_check`, 26 IPC commands, transactional `save_page` (`BEGIN IMMEDIATE` and stale `base_rev`), drafts, checkpoints, 30-day trash purge, 14-copy rotating online backups, child-process `abort()` crash test, 1,000-page load under 100 ms, `SaveQueue`, virtualized resizable `Sidebar`, centered 760 px ruled `RegisterPage`, `Ctrl+Q` never quits.
- **P2 (`p2-done`)**: Template CRUD with recursive ULID instantiation, Tiptap 3 (`SumiParagraph` levels `0..3`, CodeMirror 6 `CodeBlockNode` with 8 languages and collapse above 25 lines, `Callout`, `Toggle`, `Divider`, `Sketch`, `UniqueBlockId`), `highlight.js` and VS Code paste detection, `keymap.default.json`, central `COMMAND_REGISTRY`, `cmdk` `CommandPalette`, hold-`Ctrl` `CheatSheet`, `TemplatePicker`.
- **P3 (`p3-done`)**: `ink-core` normalization (`smooth.rs`, `gesture.rs`, `layout.rs`, `calibrate.rs`, `normalize.rs`) with 6 WASM bindings, 20 synthetic fixtures (±10% x-height, exact word count), native normalize under 5 ms, 500-word open under 100 ms, `WritingStrip`, inline SVG `InkWordNode`, 200 ms draft autosave and restore, scratch-out, 3-line `CalibrationModal`, eraser, lasso, `Alt+1..4` colors, `Ctrl+J` and `Space` join/split.
- **P4 (`p4-done`, `0229500`)**: `ink-core` `shape.rs` (`Line`, `Arrow`, `Rect`, `Ellipse`) and `detect_shape_wasm`, `FreeDrawOverlay` (`Ctrl+T`/`Esc`, amber hover dot, 400 ms shape assist with `Shift` bypass), `SketchView` (whole-rule growth, draw-only dashed border), block-anchored strokes, free-draw eraser and lasso move/copy/paste/delete with `Ctrl+Z` undo, transactional `sketches` save/load.

## Phase 5: done (`p5-done`)

FTS5 search (title/body/code/callouts/ink, callout-kind filter, punctuation-safe), backlinks, WinRT recognition background job (debounced after `save_page`, at startup, `trigger_recognition_now`), 4 new IPC commands, 20 `p5_tests` incl. the ink-only "mergesort" gate, fixed DB-04 periodic checkpoint test. Human check `H14` added.

## Phase 6: done (`p6-done`)

Markdown + SVG export (page/notebook), HTML + WebView2 PDF (page; unverified in the live app, `H15`), `ExportDialog` (`Ctrl+Shift+E`), keymap rebinding + `SettingsModal` (`Ctrl+,`), `list_trash` + `TrashScreen` (`Ctrl+Shift+Delete`), `HistoryModal` keyboard nav. Parked: notebook PDF, history content preview, web-design audit and perf pass (moved into P7-F).

## Phase 7 (`phase/p7-onenote-ux`): wave 1 in progress

Spec: `docs/PRD.md` §8.12 (UX, PN, CB, TY, NZ, QL IDs). Reference screenshots `docs/reference/*.png` and `.agents/skills/` are not in the repo; DESIGN.md was written from the text spec.

- Wave 1 (parallel subagents, uncommitted when this was written): P7-A layout/title bar (UX-01..04), P7-B fonts + migration (TY-01..03), P7-C slash menu + code box (CB-01..04), P7-D pens/Hand mode/normalization (PN-01..03, NZ-01..03).
- Orchestrator integration after wave 1: keymap entries for P7-A commands, register P7-B commands in `lib.rs`, `import './fonts'` in `main.tsx`, ink colour command changes in `commands.ts`, App.tsx wiring, full verification, commit, CI.
- Wave 2: P7-E QoL (UX-05, UX-06, QL-01..04, QL-06), P7-F design pass (QL-05 + audits).
- Close: PROGRESS coverage + human checks (Hand mode, three pens, normalization real pen, image paste, fonts, Mica), README, merge, tag `p7-done`, `pnpm build`.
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

## Resume here (2026-12-09)

- P7 is complete on `phase/p7-onenote-ux`: the Chrome visual review was done and its fixes committed (see `PROGRESS.md` → Decisions, 2026-12-09). `pnpm lint`, `pnpm test` and `pnpm build` all pass.
- Installer: `target/release/bundle/nsis/Sumi_1.0.0_x64-setup.exe` (8.74 MiB).
- After renaming the root folder, run `cargo clean -p ink-core -p sumi` once: cached test binaries keep the old path.
- Still to do by the owner: decide the author name ("Akshat Tomar" in `LICENSE`/README vs "Akshat" in the installer), push tag `v1.0.0` to publish the GitHub Release, run the installer once (finish page, shortcuts), and the `PENDING` human checks H1–H24.
