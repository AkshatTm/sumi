# Changelog

All notable changes to Sumi are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-11

### Added

- **Sumi Atelier UI/UX redesign (P8).** Unified dark palette across Obsidian Shell (`#0F1013`), Graphite Shelf (`#16181D`), Dark Rag Paper (`#1B1D22`), Elevated Slate (`#22252C`), Warm Washi Ink (`#ECEAE4`), and Refined Iris (`#9D86F0`) accent, powered by Meta's `@astryxdesign/core` `<Theme>` and bespoke SVG icons.
- Editorial `Source Serif 4` display page titles (respecting per-notebook font overrides), `Inter Variable` with `tabular-nums`, and aligned IDE code box headers with animated Copy feedback.
- Floating Tactile Pen Dock with custom nib, highlighter, eraser, and hand icons replacing radio dots; single-pill Callout header with opaque paper tint eliminating rule bleed.
- Recessed "Ink Desk" bottom Writing Strip with imperative commit pulse and smooth 140–200 ms GPU-composited micro-transitions respecting `prefers-reduced-motion`.
- **Multi-page notebook PDF export (`DB-07`)** via `export_notebook_pdf` and `ExportDialog`.
- **Version history content preview (`DB-04`)** in `HistoryModal` (`Ctrl+H`) via `get_version_snapshot`.
- **Image drag-and-drop (`QL-01`)** onto the page persisted to SQLite `images` BLOB storage.
- **`#include` / preprocessor purple highlighting (`CB-03`)** in CodeMirror 6 via `@lezer/highlight`.
- **Friendly shortcut labels** (`Alt+←`, `Esc`, `⌫`, `↵`) and tighter Command Palette fuzzy ranking (`NV-04`).

### Fixed

- Fixed bare input focus outlines (`CommandPalette`, `PageHeader`, `HistoryModal`), narrow-viewport (`1000×700`) sheet left-edge clipping and `Rule` dropdown wrapping, `EmptyStatePanel` fold visibility at `1400×900`, and faint-text contrast (`>= 4.5:1`).
- Removed unused legacy `Sidebar.tsx`.

## [1.0.1] - 2026-12-09

### Fixed

- A pen tap could still click buttons, because the browser fires `click` even when the pen's `pointerdown` is cancelled. Pen-generated clicks are now blocked unless Hand mode is on.

## [1.0.0] - 2026-12-09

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
- Continuous integration on Windows: build, lint (Biome, clippy with warnings denied, rustfmt) and tests. A release workflow builds the NSIS installer when a `v*` tag is pushed.

### Fixed before release

Found during a visual review of every screen:

- Code blocks created from the slash menu now get keyboard focus, so you can type straight away.
- The command palette ranks the best title match first and opens scrolled to the top.
- **Move Page to Section** works from the keyboard and while the page list is collapsed, and no longer lists the page's own section.
- SF Pro Display is only offered when it is actually installed.
- The page is a centered 760 px sheet again instead of filling the whole pane.
- The "Checkpoint saved" notice clears itself after a moment.
- The title-bar search box no longer shifts when the page title changes.

### Known issues

- Checks that need the real HUION HS64 pen or a human eye are still `PENDING` (`H1` to `H24` in `PROGRESS.md`): pen detection and barrel button, latency, real-handwriting normalization, Hand mode, live handwriting search, PDF and Obsidian export, key rebinding, trash and history screens, image paste, fonts, Mica title bar.
- PDF export is for single pages; export notebooks as Markdown.
- Not yet: image drag-and-drop, `#include` colouring in code boxes, friendlier key names in shortcut labels (`Alt+ArrowLeft` instead of `Alt+←`).
- The Windows installer is not code-signed; SmartScreen shows a warning on first run.

[1.1.0]: https://github.com/AkshatTm/sumi/releases/tag/v1.1.0
[1.0.1]: https://github.com/AkshatTm/sumi/releases/tag/v1.0.1
[1.0.0]: https://github.com/AkshatTm/sumi/releases/tag/v1.0.0
