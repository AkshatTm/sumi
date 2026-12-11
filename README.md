<div align="center">

<img src="docs/assets/sumi-logo.svg" alt="Sumi logo" width="96" />

# Sumi

**A notebook for people who think with a pen and work with a keyboard.**

[![CI](https://img.shields.io/github/actions/workflow/status/AkshatTm/sumi/ci.yml?branch=main&label=CI)](https://github.com/AkshatTm/sumi/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/AkshatTm/sumi?display_name=tag)](https://github.com/AkshatTm/sumi/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D4.svg)](#install)
[![Built with Tauri 2](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB.svg)](https://tauri.app)

<img src="docs/assets/screenshot-page.jpg" alt="A Sumi page with a Complexity callout and a C++ code block" width="900" />

</div>

## Why I made this

I study data structures, Rust and system design, and my notes never fit in one app. I want to draw a recursion tree by hand, paste a function straight from VS Code, write "worst case O(n²)" in my own handwriting, and then find all of it again three weeks later with one search.

OneNote gets close, but the pen keeps clicking things it shouldn't, code looks bad, and my notes live on someone else's server. So I built Sumi.

My setup is a HUION pen tablet in my right hand and the keyboard and touchpad under my left. Sumi is designed around that split: **the pen only writes, and everything else is the keyboard's job.** The pen never clicks a button, steals focus or moves your cursor by accident.

Everything stays in a single SQLite file on your own disk. Sumi never goes online.

## What it does

**Handwriting that lands neatly on the page.** You write a line in a strip at the bottom of the window. When you pause, Sumi smooths it, straightens the slant, splits it into words and places it on the ruled lines at the right size. Those ink words wrap and reflow like typed text, so you can mix typing and handwriting in the same sentence.

**Drawing when you need it.** Press `Ctrl+T` and the pen draws freely at true size, which is what you want for diagrams and trees. Hold the pen still at the end of a stroke and it snaps into a clean line, arrow, rectangle or ellipse. Sketches drawn over a code block stay attached to it when you move the block.

**Code that looks like your editor.** Type `/cpp`, `/py` or `/rust` and you get a code box with VS Code Dark+ colours, line numbers, a copy button and a language picker. Paste from VS Code with `Ctrl+Shift+C` and the language is detected for you.

**Find anything, including your handwriting.** `Ctrl+Shift+F` searches titles, text, code, callouts and handwriting across every notebook. Handwriting is recognised in the background by the offline Windows ink recognizer, so a word you wrote by hand turns up in search just like typed text.

**A layout you already know.** Notebooks with coloured sections on the left, a page list, then the page, like OneNote. Both side panes collapse when you want room to write.

**Keyboard first.** Every action is in the command palette (`` Ctrl+` ``). Hold `Ctrl` for a second to see every shortcut. Rebind any of them in Settings.

**Small things that help:**

- Three pens: a normal pen, a red pen and a highlighter that sits under your ink
- Callouts for Key idea, Complexity, Edge case, Mistake and Note
- To-dos, toggles, dividers and pasted images
- Templates for an algorithm topic, a Rust concept or a system design page
- Star pages to revise later, and go back and forward through the pages you visited
- Version history, a 30-day trash and a daily backup that keeps the last 14 copies
- Export to Markdown with SVG images (it opens as an Obsidian vault), or pages and whole notebooks to HTML or PDF

<p align="center">
  <img src="docs/assets/screenshot-palette.jpg" alt="The command palette filtered to insert commands" width="440" />
  <img src="docs/assets/screenshot-welcome.jpg" alt="The welcome tour explaining pens and modes" width="440" />
</p>

## Install

1. Download `Sumi_1.1.0_x64-setup.exe` from the [latest release](https://github.com/AkshatTm/sumi/releases/latest).
2. Run it. It installs for your user account only, so no admin rights are needed.

The installer isn't code-signed yet, so Windows SmartScreen will probably warn you. Click **More info**, then **Run anyway**.

You'll need Windows 10 or 11 (64-bit). The WebView2 runtime comes with Windows 11, and the installer fetches it on older systems. A pen tablet is optional: without one you can still type, paste code and use every command, but handwriting needs a pen.

## First five minutes

1. Open Sumi. A short welcome tour shows where your notes are saved and how the pen works. You can bring it back later with `Ctrl+Alt+/`.
2. Run **Calibrate Handwriting** (`Ctrl+Alt+C`) and write the sample lines. This teaches Sumi your letter size and spacing.
3. Make a page with `Ctrl+N`, or start from a template with `Ctrl+Shift+N`.
4. Write in the strip at the bottom. Pause for about a second and the line moves onto the page.
5. Type `/` at the start of a line to add code, a callout, a to-do or an image.

Notes are saved to `C:\LocalNotes\sumi.db` by default, and you can pick a different folder in the tour. There's no save button; saving is continuous.

## Shortcuts worth learning first

| Shortcut             | What it does                            |
| -------------------- | --------------------------------------- |
| `` Ctrl+` ``         | Command palette                         |
| `Ctrl+Q`             | Jump to a page (it never quits the app) |
| `Ctrl+Shift+F`       | Search everything                       |
| `Ctrl+N`             | New page                                |
| `Ctrl+T`             | Free-draw on and off                    |
| `Ctrl+Shift+H`       | Switch the pen between Write and Hand   |
| `Alt+1` / `2` / `3`  | Pen, red pen, highlighter               |
| `Ctrl+E`             | Eraser                                  |
| `Ctrl+1` to `Ctrl+4` | Text size, from Small to Heading        |
| `Ctrl+Shift+C`       | Paste clipboard as a code block         |
| `Ctrl+H`             | Version history                         |
| Hold `Ctrl`          | Show every shortcut                     |

The complete list is in [docs/KEYBOARD_SHORTCUTS.md](docs/KEYBOARD_SHORTCUTS.md), and the [user guide](docs/USER_GUIDE.md) walks through everything in more detail.

## Honest status

This is version 1.0, and everything that can be checked automatically has been: about 270 tests across Rust and TypeScript run on every push. Some things only a real pen and a pair of eyes can confirm, such as how handwriting feels on the actual tablet, pen button mapping, and latency. Those checks are listed in [PROGRESS.md](PROGRESS.md) and I'm working through them, so expect a few rough edges until a 1.0.x follow-up.

Known gaps right now:

- Windows only.
- PDF export works for single pages; for whole notebooks, export to Markdown instead.
- Images can be pasted but not yet dragged in.

## Building it yourself

You'll need the Microsoft C++ Build Tools, Rust stable with the `wasm32-unknown-unknown` target, `wasm-pack`, Node.js LTS and `pnpm`. [docs/TECH_STACK.md](docs/TECH_STACK.md) lists exact versions.

```powershell
pnpm install
pnpm dev        # builds the WASM engine and opens the app
pnpm test       # Rust and frontend tests
pnpm lint       # Biome, clippy and rustfmt
pnpm build      # installer in target/release/bundle/nsis/
```

## How it's put together

Sumi is a [Tauri 2](https://tauri.app) app. The window runs React, a [Tiptap](https://tiptap.dev) editor, [CodeMirror](https://codemirror.net) for code and a WebGPU renderer for live ink. The handwriting engine, `ink-core`, is a small pure Rust crate compiled to WebAssembly, so a line commits without a trip to the backend. The Rust backend owns the SQLite database, search, recognition, backups and export.

```text
app/               React frontend: editor, writing strip, free-draw, panes
crates/ink-core/   Handwriting engine (Rust, runs as WASM and natively)
src-tauri/         Desktop shell and backend: SQLite, search, export, recognition
docs/              Requirements, design, architecture and guides
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) gives the short tour, and [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) has the full design.

## How it was built

I wrote the requirements, the design and the rules. The code was written by AI coding agents, mostly **Claude Code** with some **Google Antigravity**, working one phase at a time (P0 to P7). No phase could start until the previous one passed its lint, tests and build. I directed the work, reviewed the results and did the checks that need a real pen. The agents' rulebook is [AGENTS.md](AGENTS.md), and the full working log is [PROGRESS.md](PROGRESS.md), if you're curious how that went.

## Contributing

Bug reports and ideas are very welcome; please open an issue. If you'd like to send code, [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup and the few house rules. For security problems, see [SECURITY.md](SECURITY.md).

## Thanks

Sumi stands on [Tauri](https://tauri.app), [Tiptap](https://tiptap.dev) and ProseMirror, [CodeMirror](https://codemirror.net) and its VS Code theme, [highlight.js](https://highlightjs.org), [SQLite](https://sqlite.org) via [rusqlite](https://github.com/rusqlite/rusqlite), [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen), [Zustand](https://github.com/pmndrs/zustand), [cmdk](https://cmdk.paco.me), [Tailwind CSS](https://tailwindcss.com), and the [Inter](https://rsms.me/inter/) typeface and others via [Fontsource](https://fontsource.org). The test handwriting is generated from the Hershey Simplex vector font.

## License

[MIT](LICENSE) © 2026 Akshat Tomar
