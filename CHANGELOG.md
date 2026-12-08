# Changelog

All notable changes to Sumi are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-08

First release.

### Added

- **P0, pen and GPU spike.** Workspace with the pure Rust `ink-core` crate (types, tessellation, stroke codec, WASM bindings), Tauri 2 shell with the high-performance GPU flag and logging, the Input Router that keeps pen events away from the UI (`IN-01`), a WebGPU live ink renderer with a Canvas 2D fallback, a performance overlay (`Ctrl+Shift+F12`), a pen test page and a fixture recorder. Constant stroke width is enforced and tested (`WS-07`).
- **P1, database and shell.** SQLite schema with WAL and `quick_check`, transactional page saves with a stale-revision check, drafts, checkpoints, 30-day trash, daily online backups with 14-copy pruning. Virtualized resizable sidebar with drag reorder, centered 760 px ruled register page, `Ctrl+Q` that never quits, and navigation shortcuts.
- **P2, typed editor.** Tiptap 3 schema with four size levels, CodeMirror 6 code blocks (C++, Rust, Python, Java, JS/TS, SQL, Go) with collapse above 25 lines, callouts, toggles, dividers and sketch regions. Central command registry, command palette, hold-`Ctrl` cheat sheet, page templates and VS Code paste detection.
- **P3, ink engine and writing strip.** Normalization pipeline in `ink-core` (smooth, scratch-out, core zone, slant, word split, baseline snap), exported to WASM. Writing strip with auto-advance, pause and `Enter` commit, draft autosave, calibration, eraser, lasso, ink word join and split, and ink colors.
- **P4, free-draw mode.** True-size drawing, sketch regions that grow in rule-line steps, block-anchored strokes, shape assist for lines, arrows, rectangles and ellipses, lasso move, copy, paste and delete, and full undo.
- **P5, find everything.** FTS5 search over titles, text, code, callouts and recognized handwriting with a callout-kind filter. Background handwriting recognition with the offline Windows ink recognizer. Quick switcher, search modal, find on page, table of contents, page links with backlinks, and version history with periodic checkpoints.
- **P6, polish and export.** Export to Markdown with SVG assets (page or notebook, one folder per section), standalone HTML and WebView2 PDF for pages. Settings screen with key rebinding and conflict detection, trash screen, and history screen with keyboard navigation and restore confirmation.
- **P7, OneNote-style UX.** Three-pane layout with coloured sections, custom title bar with Mica where available, page header, per-page rule styles (Wide, College, Grid, None), Inter UI font and per-notebook page and code fonts. Slash menu, VS Code Dark+ code boxes with a header, paste-as-code prompt, three pens (Pen, Red pen, Highlighter), pen bar, Write and Hand modes, and normalization that keeps ink inside the rules. Back and forward history, recent pages, duplicate, move and star pages, image paste, to-dos, per-page zoom, first-run empty state, a "Saved" indicator, and a design and accessibility pass with reduced-motion support. Sumi logo and app icon set, and a six-step welcome tour (`Ctrl+Alt+/`).
- Continuous integration on Windows: build, lint (Biome, clippy with warnings denied, rustfmt) and tests.

### Known issues

- Checks that need the real HUION HS64 pen or a human eye are still `PENDING` (`H1` to `H24` in `PROGRESS.md`): pen detection and barrel button, latency, real-handwriting normalization, Hand mode, live handwriting search, PDF and Obsidian export, key rebinding, trash and history screens, image paste, fonts, Mica title bar.
- PDF export is only verifiable in the running app. Notebook PDF export is not built.
- Parked: image drag-and-drop, keyboard-only move-to-section picker, content preview in version history, `#include` colouring in code boxes.
- The Windows installer is not code-signed; SmartScreen shows a warning on first run.

[1.0.0]: https://github.com/AkshatTm/sumi/releases/tag/v1.0.0
