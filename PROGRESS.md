# Sumi — Progress

The agent's working memory. Read at the start of every session and every phase; update after every completed step. Newest entries first in each log.

## Current state

| Field | Value |
| --- | --- |
| Current phase | P0 · Pen and GPU spike |
| Current task | Not started |
| Last green commit | — |
| Last updated | — |

## Phase status

| Phase | Status | Automated checks | Human checks | Merged |
| --- | --- | --- | --- | --- |
| P0 · Pen and GPU spike | Not started | — | — | — |
| P1 · Database and shell | Not started | — | — | — |
| P2 · Typed editor | Not started | — | — | — |
| P3 · Ink engine and writing strip | Not started | — | — | — |
| P4 · Free-draw mode | Not started | — | — | — |
| P5 · Find everything | Not started | — | — | — |
| P6 · Polish and export | Not started | — | — | — |

Status values: Not started · In progress · Automated checks passed · Done (human checks passed) · Blocked.

## Requirement coverage

Add a row when a requirement is implemented. IDs from `docs/PRD.md`.

| Requirement | Phase | Status | Tests | Commit |
| --- | --- | --- | --- | --- |
| — | — | — | — | — |

## Human checks

Checks only the user can do (real HS64 pen, visual feel, latency by eye). The agent adds them and keeps working; the user ticks them.

| # | Phase | Check | How to check | Status |
| --- | --- | --- | --- | --- |
| H1 | P0 | HS64 reports `pointerType = 'pen'`; touchpad reports `mouse` | Open the P0 test page, move pen and touchpad | PENDING |
| H2 | P0 | Upper pen button shows `buttons & 2` (or `F13` fallback works) | Hold the button over the test page | PENDING |
| H3 | P0 | Ink appears with no visible lag | Write fast on the test page | PENDING |
| H4 | P0 | GPU adapter shows NVIDIA | Read the adapter label on the test page | PENDING |
| H5 | P0 | Record 20 real handwriting fixture lines | Use the fixture recorder; save to `crates/ink-core/fixtures/handwriting/` | PENDING |

## Decisions

| Date | Decision | Reason | Docs updated |
| --- | --- | --- | --- |
| 2026-12-08 | Renamed product from Inkwell to Sumi (墨) across docs, package/app metadata (`Sumi`, `dev.akshat.sumi`, `sumi.db`, `sumi://page/<id>`, `@sumi/ink-core`, `sumi.exe`). | Step 0 instruction: final brand identity while keeping generic technical identifiers (`ink-core`, `inkWord`, `inkStore`). | `AGENTS.md`, `docs/*.md`, `PROGRESS.md`, `SKILLS_SETUP.md`, `MASTER_PROMPT.md` |

## Blockers

| Date | Item | What was tried | Next step |
| --- | --- | --- | --- |
| — | — | — | — |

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

| Date | Phase | Done | Checks output (summary) |
| --- | --- | --- | --- |
| — | — | — | — |
