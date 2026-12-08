<div align="center">

<img src="docs/assets/sumi-logo.svg" alt="Sumi logo" width="96" />

# Sumi

**A local-first notebook for handwritten and typed study notes, built for a pen tablet and a keyboard.**

[![CI](https://img.shields.io/github/actions/workflow/status/AkshatTm/sumi/ci.yml?branch=main&label=CI)](https://github.com/AkshatTm/sumi/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/AkshatTm/sumi?display_name=tag)](https://github.com/AkshatTm/sumi/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: Windows 11](https://img.shields.io/badge/platform-Windows%2011-0078D4.svg)](#installation)
[![Built with Tauri 2](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB.svg)](https://tauri.app)

</div>

## Why Sumi

Studying data structures and algorithms, Rust and system design is easier when you can sketch a recursion tree by hand, paste a snippet from your editor and search it all later. Most notebooks make you choose between handwriting and typing, or send your notes to a server.

Sumi keeps both in one page. The pen hand writes and draws; the other hand navigates, pastes code and runs commands from the keyboard and touchpad. Everything is stored in a single SQLite file on your own disk and the app never touches the network.

## Features

### Handwriting and pens

- A **writing strip** across the bottom of the window. Write a line with the pen and it is committed onto the ruled page as ink words that wrap and reflow with the text.
- **Strict pen isolation**: a pen only inks, erases or lassos. It never clicks, focuses or moves the caret (`IN-01`). Mouse, touchpad and keyboard do all the pointing.
- **Write mode and Hand mode** (`Ctrl+Shift+H`). Hand mode lets the pen act as a pointer: tap to click, drag to pan, press and hold then drag to select.
- **Three pens** with the same stroke thickness: Pen, Red pen and Highlighter, plus an eraser and a pen bar to pick them with the mouse.
- Eraser (`Ctrl+E`, or hold `Alt` while writing) and a **lasso** (hold the upper pen button) for selecting ink.
- Stroke width is fixed per size level. It is never scaled with geometry and never changed by pressure (`WS-07`).
- A **calibration** step (write a sample sentence three times) learns your x-height, slant and word gap, and keeps refining from committed lines.

### Writing strip normalization

- Each committed line is smoothed, deslanted, split into words and snapped to the rules at one of four size levels: Small, Body, Sub-heading and Heading.
- Sub-heading and Heading lines span 2 and 3 rule lines and feed the page table of contents.
- Scratch-out gesture to delete ink words, `Ctrl+J` to join words, `Space` to split one.
- The normalization engine is a pure Rust crate (`ink-core`) that runs as WebAssembly in the window, so a line commits without a round trip to the backend.

### Free-draw and shapes

- `Ctrl+T` switches to **free-draw**: the pen draws at true size, with no normalization, for diagrams and recursion trees.
- Drawing between paragraphs creates a **sketch region** that grows in whole rule-line steps.
- Strokes that start over a code or text block anchor to it and move with it.
- **Shape assist**: hold the pen still for about 0.4 s at the end of a stroke to snap it to a line, arrow, rectangle or ellipse. Hold `Shift` to skip it.
- Lasso, move, copy, paste and delete for sketches, all undoable with `Ctrl+Z`.

### Typed blocks and code

- Typed text uses the same four size levels as ink.
- Blocks: text, code, sketch, callout (Key idea, Complexity, Edge case, Mistake, Note), toggle, divider, to-do and image.
- A **slash menu** (`/`) with filtering. `/cpp`, `/py`, `/rust` and friends create a code block in that language.
- Code boxes use CodeMirror 6 with the VS Code Dark+ theme, a header with language, copy and collapse, and collapse above 25 lines.
- `Ctrl+Shift+C` pastes clipboard code into a code block and detects the language; pasting code elsewhere offers to convert it.
- Paste images with `Ctrl+V`; they are stored in the database and exported with the page.
- Per-notebook page fonts and code font.

### Organisation and search

- Three panes in the style of OneNote: notebooks and coloured sections, a page list, and the page. Panes collapse and resize.
- Page templates (Algorithm topic, Rust concept, System design, Blank), editable in the app.
- Back and forward history, duplicate, move to another section, and star pages to revise later.
- **Quick switcher**, **command palette**, find on page, table of contents and page links with backlinks.
- **Search across all notebooks** over titles, text, code, callouts and handwriting. Handwritten ink is recognized in the background with the offline Windows ink recognizer and indexed with SQLite FTS5.
- Version history with checkpoints, and a trash that keeps deleted pages for 30 days.
- Every command is in one registry, so it shows up in the palette, in the hold-`Ctrl` cheat sheet and in the rebindable keymap.

### Export

- Export a page or notebook to **Markdown with SVG assets**, laid out as one folder per section, so it opens as an Obsidian vault.
- Export a page to standalone HTML or PDF (PDF uses the WebView2 print engine).

### Privacy and offline

- 100% offline. No network calls, no telemetry, no CDN assets; fonts are bundled.
- All notes live in one SQLite file written in transactions (WAL mode). Uncommitted handwriting is saved as a draft every 200 ms.
- A daily online backup is kept, with the 14 most recent copies.

## Screenshots

Screenshots will be added to [`docs/assets/`](docs/assets/) and linked here.

## Installation

1. Download `Sumi_1.0.0_x64-setup.exe` from the [GitHub Releases](https://github.com/AkshatTm/sumi/releases) page.
2. Run the installer.

Requirements:

- Windows 10 or Windows 11, x64. Sumi is designed and checked on Windows 11.
- Microsoft Edge WebView2 Runtime. It is preinstalled on Windows 11 and the installer bootstraps it if missing.
- A pen tablet is optional. Without one you can type, use the keyboard commands and paste code; handwriting needs a pen that reports `pointerType = 'pen'`.

The installer is not code-signed, so Windows SmartScreen may warn that the publisher is unknown. Choose **More info**, then **Run anyway**.

## Quick start

1. Launch Sumi. A six-step welcome tour introduces where your notes live, the pen and its modes, calibration and the notebook font. Reopen it any time with **Show Welcome Tour** (`Ctrl+Alt+/`).
2. Your notes are stored in `C:\LocalNotes\sumi.db` by default. If that folder is not writable, Sumi falls back to its configuration folder. You can choose another folder in the tour or from the sidebar (see the [user guide](docs/USER_GUIDE.md#backups-and-data-location)).
3. Run **Calibrate Handwriting** (`Ctrl+Alt+C`) and write the sample lines so the normalizer learns your hand.
4. Create a page with `Ctrl+N` or from a template with `Ctrl+Shift+N`.
5. Write in the strip at the bottom; pause for about a second and the line lands on the page.
6. Type `/` at the start of a line to insert a code block, callout, to-do, divider or image.
7. Press `Ctrl+Shift+F` to search everything, or `` Ctrl+` `` to open the command palette.

Hold `Ctrl` for one second to show the cheat sheet of every shortcut.

## Keyboard shortcuts

| Shortcut            | Action                          |
| ------------------- | ------------------------------- |
| `` Ctrl+` ``        | Command palette                 |
| `Ctrl+Q`            | Quick switcher (never quits)    |
| `Ctrl+Shift+F`      | Search all notebooks            |
| `Ctrl+F`            | Find on page                    |
| `Ctrl+N`            | New page                        |
| `Ctrl+Shift+N`      | New page from template          |
| `Ctrl+T`            | Toggle free-draw mode           |
| `Ctrl+E`            | Toggle eraser mode              |
| `Ctrl+Shift+H`      | Toggle Hand mode                |
| `Alt+1` / `2` / `3` | Pen / Red pen / Highlighter     |
| `Ctrl+1` to `4`     | Size level Small to Heading     |
| `Ctrl+Shift+C`      | Paste code block                |
| `Ctrl+Shift+A` + K  | Key idea callout (also C/E/M/N) |
| `Ctrl+H`            | Version history                 |
| `Ctrl+Shift+E`      | Export                          |
| `Ctrl+,`            | Settings and key rebinding      |

The full list is in [`docs/KEYBOARD_SHORTCUTS.md`](docs/KEYBOARD_SHORTCUTS.md).

## Building from source

Prerequisites (see [`docs/TECH_STACK.md`](docs/TECH_STACK.md) section 2):

- Microsoft C++ Build Tools ("Desktop development with C++")
- Rust stable (`x86_64-pc-windows-msvc`) with the `wasm32-unknown-unknown` target, `clippy` and `rustfmt`
- `wasm-pack`
- Node.js LTS and `pnpm`
- WebView2 Runtime

```powershell
pnpm install
pnpm wasm
pnpm dev
```

Build the installer:

```powershell
pnpm build
```

The NSIS installer is written to `target/release/bundle/nsis/`.

Checks:

```powershell
pnpm test
pnpm lint
pnpm bench
```

## Project structure

```text
app/                 React 19 frontend (Vite): editor, writing strip, free-draw, panes, stores
  src/input/         Input Router and pen commands
  src/strip/         Writing strip
  src/draw/          Free-draw overlay and sketches
  src/editor/        Tiptap schema, blocks, CodeMirror code boxes
  src/gpu/           WebGPU live ink renderer
  tests/             Vitest suites
crates/ink-core/     Pure Rust ink engine (WASM and native): smoothing, normalization, shapes, codec
src-tauri/           Tauri 2 shell and Rust backend: SQLite, IPC, jobs, export, recognition
  migrations/        SQL schema migrations
docs/                PRD, system design, tech stack, visual design, architecture, user guide
.github/             CI workflow and issue and pull request templates
```

## Architecture

The window (WebView2) runs the UI, the Input Router, the editor and `ink-core` compiled to WebAssembly. The Tauri core process owns the SQLite database, background jobs, export and handwriting recognition. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for an overview and [`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md) for the full design.

## Development status

| Phase | Scope                        | Status                  | Tag       |
| ----- | ---------------------------- | ----------------------- | --------- |
| P0    | Pen and GPU spike            | Automated checks passed | `p0-done` |
| P1    | Database and shell           | Automated checks passed | `p1-done` |
| P2    | Typed editor                 | Automated checks passed | `p2-done` |
| P3    | Ink engine and writing strip | Automated checks passed | `p3-done` |
| P4    | Free-draw mode               | Automated checks passed | `p4-done` |
| P5    | Find everything              | Automated checks passed | `p5-done` |
| P6    | Polish and export            | Automated checks passed | `p6-done` |
| P7    | OneNote-style UX             | Automated checks passed | `p7-done` |

Detailed requirement coverage and the open human checks are in [`PROGRESS.md`](PROGRESS.md).

## Roadmap and known limitations

- **Hardware checks pending.** Everything that needs the real HUION HS64 pen or a human eye is automated with synthetic input and recorded as `PENDING` in `PROGRESS.md` (pen detection, barrel button lasso, latency, normalization on real handwriting, Hand mode, live handwriting search, Mica title bar). Expect rough edges until these are confirmed.
- PDF export is built on the WebView2 print engine and has only been verified in the running app, not in automated tests.
- Notebook-level PDF export is not built; export a notebook as Markdown instead.
- Parked: image drag-and-drop, a keyboard-only move-to-section picker, a content preview in version history, and `#include` colouring in code boxes.
- Windows only. The installer is unsigned.

## Development process

Sumi was built with AI coding agents, **Claude Code** (Anthropic) and **Google Antigravity**, orchestrated phase by phase (P0 to P7) against a written product requirements document with test-first gates: each phase had to pass lint, tests and a build before the next one started. The human author directed the work, reviewed the results and carries out the hardware checks that need the real pen. The rules the agents followed are in [`AGENTS.md`](AGENTS.md) and the working log is in [`PROGRESS.md`](PROGRESS.md).

## Contributing

Contributions are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Security

To report a vulnerability, see [`SECURITY.md`](SECURITY.md).

## Documentation

- [User guide](docs/USER_GUIDE.md)
- [Keyboard shortcuts](docs/KEYBOARD_SHORTCUTS.md)
- [Architecture overview](docs/ARCHITECTURE.md)
- [Product requirements](docs/PRD.md)
- [System design](docs/SYSTEM_DESIGN.md)
- [Tech stack](docs/TECH_STACK.md)
- [Visual design](docs/DESIGN.md)
- [Changelog](CHANGELOG.md)

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Akshat Tomar.

## Acknowledgements

- [Tauri](https://tauri.app) for the desktop shell
- [Tiptap](https://tiptap.dev) and ProseMirror for the page editor
- [CodeMirror](https://codemirror.net) and the VS Code theme package for code boxes
- [highlight.js](https://highlightjs.org) for language detection
- [Zustand](https://github.com/pmndrs/zustand), [cmdk](https://cmdk.paco.me) and [Tailwind CSS](https://tailwindcss.com)
- [SQLite](https://sqlite.org) through [rusqlite](https://github.com/rusqlite/rusqlite)
- [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen) and [wasm-pack](https://github.com/rustwasm/wasm-pack)
- Hershey Simplex vector font, used to generate synthetic handwriting test fixtures
- [Inter](https://rsms.me/inter/) and the other typefaces bundled through [Fontsource](https://fontsource.org)
