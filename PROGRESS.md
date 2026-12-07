# Sumi — Progress

The agent's working memory. Read at the start of every session and every phase; update after every completed step. Newest entries first in each log.

## Current state

| Field             | Value                                              |
| ----------------- | -------------------------------------------------- |
| Current phase     | P2 · Typed editor                                  |
| Current task      | P2.1 Editor dependencies and template IPC contract |
| Last green commit | `183b7e7` (`P1: merge phase/p1-database-shell`)    |
| Last updated      | 2026-12-08                                         |

## Phase status

| Phase                             | Status                  | Automated checks                                              | Human checks          | Merged    |
| --------------------------------- | ----------------------- | ------------------------------------------------------------- | --------------------- | --------- |
| P0 · Pen and GPU spike            | Automated checks passed | Passed (`wasm`, `build`, `lint`, `test`, `bench`, `ui-check`) | `PENDING` (`H1`–`H5`) | `p0-done` |
| P1 · Database and shell           | Automated checks passed | Passed (`wasm`, `build`, `lint`, `test`, `ui-check`)          | `PENDING` (`H6`–`H7`) | `p1-done` |
| P2 · Typed editor                 | In progress             | —                                                             | —                     | —         |
| P3 · Ink engine and writing strip | Not started             | —                                                             | —                     | —         |
| P4 · Free-draw mode               | Not started             | —                                                             | —                     | —         |
| P5 · Find everything              | Not started             | —                                                             | —                     | —         |
| P6 · Polish and export            | Not started             | —                                                             | —                     | —         |

Status values: Not started · In progress · Automated checks passed · Done (human checks passed) · Blocked.

## P2 Task List

| Task                                                                                                                                                                                                                                          | Track              | Requirement IDs                             | Proving test / check                                                                                | Status  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------- |
| P2.1 Install Tiptap 3, CodeMirror 6, highlight.js, cmdk & template IPC contract                                                                                                                                                               | Orchestrator       | `PG-03`, `BL-01`, `BL-02`                   | `pnpm --filter sumi build` + `pnpm lint`                                                            | Done    |
| P2.2 Backend template CRUD (`list_templates`, `upsert_template`, `delete_template`), ULID template instantiation & initial headings                                                                                                           | B (`src-tauri/**`) | `PG-03`, `SZ-04`                            | `cargo test -p sumi` (`db_tests.rs`)                                                                | Pending |
| P2.3 Language detection (`highlight.js/lib/core` + VS Code clipboard hint) & Tiptap 3 schema (`paragraph` levels 0-3, CodeMirror `codeBlock` >25 line collapse, `callout`, `toggle`, `divider`, `sketch`, `UniqueBlockId`, block move/delete) | C (`app/**`)       | `SZ-01`–`SZ-04`, `BL-01`–`BL-07`            | `vitest run` (`languageDetect.test.ts`, `editorBlocks.test.tsx`)                                    | Pending |
| P2.4 Central command registry, `keymap.default.json`, `Ctrl+Shift+A` callout chord, `cmdk` Command Palette, hold-`Ctrl` Cheat Sheet, Template Picker/Editor, and `RegisterPage` Tiptap integration                                            | C (`app/**`)       | `PG-03`, `NV-04`, `NV-09`, `BL-05`, `IN-01` | `vitest run` (`commandsAndOverlays.test.tsx`, `registerPage.test.tsx`) + Chrome DevTools inspection | Pending |

## P1 Task List

| Task                                                                                                                                                                                               | Track              | Requirement IDs                                               | Proving test / check                                                                                       | Status |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------ |
| P1.1 Shared contracts, `ink-core` DEFLATE blob helpers, P1 dependencies                                                                                                                            | Orchestrator       | `DB-01`, `NV-01`                                              | `cargo check --workspace` + `pnpm exec biome check .`                                                      | Done   |
| P1.2 SQLite schema (`001_initial.sql`), WAL + `quick_check`, repository CRUD, `save_page` transaction & stale rev check, drafts, checkpoints                                                       | B (`src-tauri/**`) | `DB-01`, `DB-02`, `DB-03`, `DB-05`, `PG-04`, `NF-07`, `NF-09` | `cargo test -p sumi` (`db_tests.rs`, child-process crash test, 1,000-page load < 100 ms)                   | Done   |
| P1.3 Daily online SQLite backup, 14-copy pruning, restore latest backup, 30-day trash purge                                                                                                        | B (`src-tauri/**`) | `DB-05`, `DB-06`, `NF-07`                                     | `cargo test -p sumi` (backup/restore & pruning tests)                                                      | Done   |
| P1.4 IPC client + in-memory fallback, serialized `SaveQueue`, `treeStore`, `pageStore`, P1 shortcuts (`Ctrl+Q` blocked, `Ctrl+N`, `Ctrl+Tab`, `Ctrl+S`, `F11`, zoom)                               | C (`app/**`)       | `DB-02`, `DB-03`, `NV-01`, `NV-02`, `NV-08`                   | `vitest run` (`saveQueue.test.ts`, `inputRouter.test.ts`)                                                  | Done   |
| P1.5 Virtualized resizable `Sidebar` (`fractional-indexing` drag reorder, trash drawer, status bar) & `RegisterPage` (760 px centered, muted red margin, per-notebook rule lines, auto title+date) | C (`app/**`)       | `PG-01`, `PG-02`, `PG-04`, `NV-01`, `NV-08`, `IN-01`, `IN-02` | `vitest run` (`sidebarTree.test.tsx`, `registerPage.test.tsx`) + `vite build` + Chrome DevTools inspection | Done   |

## P0 Task List

| Task                                                                                            | Track                    | Requirement IDs                             | Proving test / check                                                                                        | Status |
| ----------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------ |
| P0.1 Workspace & shared contracts (`Cargo.toml`, `package.json`, `biome.json`, IPC/WASM types)  | Orchestrator             | `NF-08`                                     | `pnpm lint`                                                                                                 | Done   |
| P0.2 `ink-core` types, tessellation, stroke codec, WASM bindings                                | A (`crates/ink-core/**`) | `WS-07`, `NF-01`                            | `cargo test -p ink-core` (`proptest` codec round-trip, constant stroke width invariant)                     | Done   |
| P0.3 Hershey Simplex font & synthetic fixture generator (20 lines)                              | A (`crates/ink-core/**`) | `SYSTEM_DESIGN §13`                         | `cargo run -p ink-core --example gen_fixtures` + fixture schema tests                                       | Done   |
| P0.4 Tauri 2 shell, `--force_high_performance_gpu`, logging, fixture command, Sumi icons        | B (`src-tauri/**`)       | `NF-06`, `NF-08`                            | `cargo test -p sumi` + `cargo clippy --workspace -- -D warnings`                                            | Done   |
| P0.5 Input Router (`IN-01`, `IN-02`, `IN-04`, `IN-06`, `IN-07`)                                 | C (`app/**`)             | `IN-01`, `IN-02`, `IN-04`, `IN-06`, `IN-07` | `vitest run` (`inputRouter.test.ts` synthetic pen/mouse tests)                                              | Done   |
| P0.6 WebGPU live ink renderer, perf overlay (`Ctrl+Shift+F12`), pen test page, fixture recorder | C (`app/**`)             | `NF-01`, `NF-06`, `NF-10`, `IN-06`, `IN-07` | `vitest run` (`perfTracker.test.ts`, `fixtureRecorder.test.ts`) + `vite build` + Chrome DevTools inspection | Done   |

## Requirement coverage

Add a row when a requirement is implemented. IDs from `docs/PRD.md`.

| Requirement | Phase | Status                                      | Tests                                                                                                                           | Commit                    |
| ----------- | ----- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `IN-01`     | P0    | Automated pass (real HS64 in `H1`)          | `app/tests/inputRouter.test.ts` (pen never clicks/focuses/contextmenu)                                                          | `phase/p0-pen-gpu-spike`  |
| `IN-02`     | P0    | Automated pass                              | `app/tests/inputRouter.test.ts` (mouse/touch passthrough)                                                                       | `phase/p0-pen-gpu-spike`  |
| `IN-04`     | P0    | Automated pass (real barrel button in `H2`) | `app/tests/inputRouter.test.ts` (`buttons & 2` and `F13` lasso)                                                                 | `phase/p0-pen-gpu-spike`  |
| `IN-06`     | P0    | Automated pass                              | `app/tests/inputRouter.test.ts` (mouse down in writing strip raises banner)                                                     | `phase/p0-pen-gpu-spike`  |
| `IN-07`     | P0    | Automated pass                              | `app/tests/inputRouter.test.ts` (hover updates coordinates & mode imperatively)                                                 | `phase/p0-pen-gpu-spike`  |
| `WS-07`     | P0    | Automated pass                              | `crates/ink-core/tests/p0_tests.rs` (`ws07_constant_stroke_width_invariant_across_5x_geometry_scale`)                           | `phase/p0-pen-gpu-spike`  |
| `NF-01`     | P0    | Automated pass (latency by eye in `H3`)     | `app/tests/inkRenderer.test.ts`, `app/tests/perfTracker.test.ts`, `crates/ink-core/benches/ink_bench.rs`                        | `phase/p0-pen-gpu-spike`  |
| `NF-06`     | P0    | Automated pass (real NVIDIA check in `H4`)  | `app/tests/inkRenderer.test.ts`, `src-tauri/tauri.conf.json` (`--force_high_performance_gpu`)                                   | `phase/p0-pen-gpu-spike`  |
| `NF-08`     | P0    | Automated pass                              | `src-tauri/tauri.conf.json` CSP (`self` + `wasm-unsafe-eval`), zero external assets                                             | `phase/p0-pen-gpu-spike`  |
| `NF-10`     | P0    | Automated pass                              | `app/tests/perfTracker.test.ts`, `app/tests/inputRouter.test.ts` (`Ctrl+Shift+F12`)                                             | `phase/p0-pen-gpu-spike`  |
| `DB-01`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs` (`settings_and_resolve_db_path_and_choose_db_folder`)                                             | `phase/p1-database-shell` |
| `DB-02`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs` (`save_page_atomic_and_stale_revision_rejection`), `app/tests/saveQueue.test.ts`                  | `phase/p1-database-shell` |
| `DB-03`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs` (`checkpoints_prune_unlabelled_beyond_50_and_restore_version`), `app/tests/registerPage.test.tsx` | `phase/p1-database-shell` |
| `DB-05`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs` (`trash_restore_and_30_day_purge`), `app/tests/sidebarTree.test.tsx`                              | `phase/p1-database-shell` |
| `DB-06`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs` (`backup_14_copy_pruning_backup_if_due_and_restore_latest`)                                       | `phase/p1-database-shell` |
| `PG-01`     | P1    | Automated pass (visual check in `H6`)       | `app/tests/registerPage.test.tsx` (760 px centered register, muted red margin, horizontal rules)                                | `phase/p1-database-shell` |
| `PG-02`     | P1    | Automated pass                              | `app/tests/registerPage.test.tsx` (automatic title + formatted date)                                                            | `phase/p1-database-shell` |
| `PG-04`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs`, `app/tests/registerPage.test.tsx` (per-notebook rule spacing)                                    | `phase/p1-database-shell` |
| `NV-01`     | P1    | Automated pass                              | `app/tests/sidebarTree.test.tsx` (1,000-page virtualization, CRUD, fractional-indexing drag reorder)                            | `phase/p1-database-shell` |
| `NV-02`     | P1    | Automated pass                              | `app/tests/registerPage.test.tsx` (`Ctrl+N`, `Ctrl+Tab`, `Ctrl+Shift+Tab`)                                                      | `phase/p1-database-shell` |
| `NV-03`     | P1    | Partial (`Ctrl+Q` quit blocked)             | `app/tests/inputRouter.test.ts`, `app/tests/registerPage.test.tsx` (`Ctrl+Q` prevented)                                         | `phase/p1-database-shell` |
| `NV-08`     | P1    | Automated pass                              | `app/tests/registerPage.test.tsx`, `app/tests/inputRouter.test.ts` (`Ctrl+Shift+S`, `F11`, zoom)                                | `phase/p1-database-shell` |
| `NF-07`     | P1    | Automated pass (Tauri kill check in `H7`)   | `src-tauri/tests/db_tests.rs` (`crash_recovery_child_process_abort`)                                                            | `phase/p1-database-shell` |
| `NF-09`     | P1    | Automated pass                              | `src-tauri/tests/db_tests.rs` (`list_tree_1000_pages_under_100ms`)                                                              | `phase/p1-database-shell` |

## Human checks

Checks only the user can do (real HS64 pen, visual feel, latency by eye). The agent adds them and keeps working; the user ticks them.

| #   | Phase | Check                                                           | How to check                                                              | Status  |
| --- | ----- | --------------------------------------------------------------- | ------------------------------------------------------------------------- | ------- |
| H1  | P0    | HS64 reports `pointerType = 'pen'`; touchpad reports `mouse`    | Open the P0 test page, move pen and touchpad                              | PENDING |
| H2  | P0    | Upper pen button shows `buttons & 2` (or `F13` fallback works)  | Hold the button over the test page                                        | PENDING |
| H3  | P0    | Ink appears with no visible lag                                 | Write fast on the test page                                               | PENDING |
| H4  | P0    | GPU adapter shows NVIDIA                                        | Read the adapter label on the test page                                   | PENDING |
| H5  | P0    | Record 20 real handwriting fixture lines                        | Use the fixture recorder; save to `crates/ink-core/fixtures/handwriting/` | PENDING |
| H6  | P1    | Visual check of centered 760 px ruled register & sidebar layout | Launch `pnpm dev`, check sidebar resize, red margin line, rules, and zoom | PENDING |
| H7  | P1    | Real Tauri force-quit mid-edit durability check                 | Edit a page in the desktop app, kill `sumi.exe` in Task Manager, reopen   | PENDING |

## Decisions

| Date       | Decision                                                                                                                                                                                                                                                 | Reason                                                                                                                                               | Docs updated                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 2026-12-08 | Configured `app/vite.config.ts` and `app/tsconfig.json` `@sumi/ink-core` path alias to `app/src/wasm/ink-core/ink_core.js` with `import.meta.glob` lazy loading in `inkRenderer.ts` and `wasm-pack` `--dev`/`--release` flag ordering before crate path. | Allows `tsc`, Vite, and Vitest to build/test cleanly both with and without prebuilt WASM while sharing one contract.                                 | `PROGRESS.md`                                                                  |
| 2026-12-08 | `ink-core` `tessellate` outputs flat triangle-list `[x0, y0, ...]` vertices with 0.01 px epsilon segments for 1-point taps, and `outline_path` emits closed SVG `M/L/Z` contours.                                                                        | Supports single-draw-call WebGPU triangle rendering (`alphaMode: 'premultiplied'`) and round tap dots without NaN or scaling stroke width (`WS-07`). | `PROGRESS.md`                                                                  |
| 2026-12-08 | Renamed product from Inkwell to Sumi (墨) across docs, package/app metadata (`Sumi`, `dev.akshat.sumi`, `sumi.db`, `sumi://page/<id>`, `@sumi/ink-core`, `sumi.exe`).                                                                                    | Step 0 instruction: final brand identity while keeping generic technical identifiers (`ink-core`, `inkWord`, `inkStore`).                            | `AGENTS.md`, `docs/*.md`, `PROGRESS.md`, `SKILLS_SETUP.md`, `MASTER_PROMPT.md` |

## Blockers

| Date | Item | What was tried | Next step |
| ---- | ---- | -------------- | --------- |
| —    | —    | —              | —         |

## Session log

### Understanding Summary

1. Sumi is a local-first Windows 11 desktop notebook for DSA, Rust, and system design notes using a HUION HS64 pen tablet (right hand) and keyboard/touchpad (left hand).
2. Stack: Tauri 2 + Rust backend (`rusqlite` bundled SQLite + FTS5) + `ink-core` Rust crate compiled to WASM (`@sumi/ink-core`) and native + React 19 + Tiptap 3 + CodeMirror 6 + raw WebGPU + Tailwind 4.
3. Strict input isolation (`IN-01`): pen events (`pointerType === 'pen'`) only ink, erase, or lasso via one capture-phase Input Router; they never click UI, focus elements, or move the caret.
4. Writing strip normalizes handwritten lines onto fixed ruled register lines at four fixed size levels (`Small`, `Body`, `Sub-heading`, `Heading`) with constant, unscaled stroke width (`WS-07`).
5. Free-draw mode (`Ctrl+T`) turns off normalization for true-size diagrams, sketch regions, block-anchored strokes, and shape assist (`line`, `arrow`, `rect`, `ellipse`).
6. Persistence is strictly offline and single-file SQLite (`C:\LocalNotes\sumi.db`) with transactional commits, 200 ms strip draft autosave, 30-day trash, and 14-day rotating backups.
7. Visual design (`docs/DESIGN.md`): dark quiet register (`#0E0F11` app, `#141518` page, `#1B1D21` raised), 760 px centered page with 28 px rules and muted red margin, system fonts, zero gradients.
8. Code rules: zero comments in source files, TypeScript strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `any`), Rust `clippy -D warnings` + `fmt` clean, no `unwrap()`/`expect()` outside tests.
9. Hardware/visual checks (HS64 pen, GPU feel) go to `Human checks` as `PENDING`; automated suites use synthetic `PointerEvent`s and Hershey Simplex synthetic handwriting fixtures.
10. Work proceeds strictly phase by phase (`P0` → `P6`), test-first, with frequent green commits pushed to GitHub and verified via CI before merging and tagging `p<n>-done`.

| Date       | Phase                   | Done                                                                                                                                                                                                                                                                                                | Checks output (summary)                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-08 | P1 · Database and shell | Implemented SQLite persistence (`001_initial.sql`, WAL, `quick_check`, 26 new IPC commands, 30-day trash, daily online backups with 14-copy pruning, checkpoints), serialized `SaveQueue`, virtualized resizable `Sidebar` (`fractional-indexing`), 760 px ruled `RegisterPage`, and P1 shortcuts.  | `pnpm wasm` (exit 0); `pnpm --filter sumi build` (`tsc --noEmit` + Vite 60 modules, exit 0); `pnpm lint` (Biome 49 files, clippy `-- -D warnings`, `cargo fmt --check`, exit 0); `pnpm test` (`ink-core` 9 passed, `sumi_lib` 4 passed, `db_tests` 13 passed including 1,000-page < 100 ms & child-process `abort()` crash test, Vitest 7 files / 35 tests passed); browser check (`http://localhost:1420` 0 console errors); zero-comment audit clean. |
| 2026-12-08 | P0 · Pen and GPU spike  | Completed P0 workspace, `ink-core` tessellation/codec/WASM + 20 synthetic Hershey Simplex fixtures, Tauri 2 shell (`--force_high_performance_gpu`, tracing, icons, fixture IPC), Input Router (`IN-01`), WebGPU live ink + Canvas 2D fallback, `PerfOverlay`, `PenTestPage`, and `FixtureRecorder`. | `pnpm wasm` (exit 0); `pnpm --filter sumi build` (`tsc --noEmit` + Vite 45 modules, exit 0); `pnpm lint` (Biome 41 files, clippy `-- -D warnings`, `cargo fmt --check`, exit 0); `pnpm test` (`ink-core` 8 passed, `sumi_lib` 4 passed, Vitest 4 files / 23 tests passed); `cargo bench -p ink-core -- --test` (3 benchmarks ok); browser check (`http://localhost:1420` 0 console errors, WebGPU active); zero-comment audit clean.                    |
