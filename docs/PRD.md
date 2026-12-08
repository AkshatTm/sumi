# Sumi — Product Requirements Document

| Field          | Value                                                                                  |
| -------------- | -------------------------------------------------------------------------------------- |
| Product        | Sumi                                                                                   |
| Owner          | Akshat Tomar                                                                           |
| Platform       | Windows 11 desktop, local-only                                                         |
| Input hardware | HUION HS64 screenless pen tablet + laptop keyboard + touchpad                          |
| Status         | Ready to build, Phase 0                                                                |
| Last updated   | 2026-12-08                                                                             |
| Companion docs | `SYSTEM_DESIGN.md` · `TECH_STACK.md` · `DESIGN.md` · `../AGENTS.md` · `../PROGRESS.md` |

---

## 1. Summary

Sumi is a local-first Windows desktop note app for coding notes: DSA, Rust and, later, system design. It combines a OneNote-style notebook tree, Notion-style blocks, Obsidian-grade code blocks and Excalidraw-style freehand drawing. What sets it apart is that **every handwritten line is automatically normalized onto ruled register lines at a fixed size**, so notes written on a screenless tablet look as neat as a good handwritten register.

The **right hand only writes or draws** with the pen. The **left hand does everything else** with the keyboard and touchpad.

---

## 2. Problem

| Problem                                                                        | Seen in                        |
| ------------------------------------------------------------------------------ | ------------------------------ |
| Handwriting on a screenless tablet comes out too big, uneven and off the lines | OneNote                        |
| Shrinking ink to fit the lines makes strokes thick and ugly                    | OneNote                        |
| The pen hits sidebars and UI, and keeps switching between pointing and writing | OneNote, Obsidian + Excalidraw |
| Eye-hand disconnect: hard to tell where a stroke will land                     | All apps with a screenless pad |
| Code blocks need add-ins (OneMore) or a separate app                           | OneNote                        |
| Mode switching between canvas and text is clunky                               | Obsidian + Excalidraw          |
| Pop-ups, ink-to-text conversion and cloud (OneDrive) get in the way            | Windows Ink, OneNote           |

---

## 3. User

One user: a CS student who writes DSA and Rust notes daily from lectures and practice, and later system design notes. He uses a HUION HS64 in his right hand, and his left hand stays on the laptop keyboard and touchpad. He works fast and wants maximum speed with minimum friction.

---

## 4. Goals and non-goals

### Goals

1. Handwritten notes that look neat and uniform with no manual resizing.
2. A pen that only writes or draws; nothing it does can accidentally click, select or navigate.
3. Every command reachable with the left hand on the keyboard.
4. First-class code blocks pasted from VS Code.
5. Freehand dry-runs, recursion trees and flowcharts on the same page as the code.
6. Fully local storage, crash-safe, with backups and export.
7. Smoothness: ink appears on the next frame; scrolling never stutters.

### Non-goals

- Cloud sync, accounts, collaboration, mobile apps
- Paint-style drawing toolbars (brushes, fills, layers)
- Rich document formatting beyond what coding notes need
- AI features in the first build (parked, section 11)
- macOS and Linux support (the stack allows it later; it is not tested now)

---

## 5. Core principles

1. **The pen writes and draws, nothing else.** Exceptions: the lower pen button scrolls; holding the upper pen button selects.
2. **The left hand runs everything else.** The touchpad places the caret, and new writing lands at the caret.
3. **Size levels instead of heading blocks.** Four fixed sizes; the two largest become the two heading levels.
4. **Handwriting behaves like text.** Ink words wrap, reflow, select, delete and undo like typed words.
5. **Free-draw mode turns normalization off.** One key toggles it.
6. **Smooth is a requirement, not a nice-to-have.**
7. **Local first, one database file.**

---

## 6. Information architecture

```text
Notebook            DSA
  Section           Divide and Conquer
    Page            Quick Sort
      Blocks        text · code · sketch · callout · toggle · divider
```

- Structure lives in the sidebar, the way OneNote does it. Each page covers one topic.
- Maximum heading depth on a page: 2 (Heading, Sub-heading).

---

## 7. Primary workflow: writing a Quick Sort page

| Step | Left hand                                    | Right hand                         | Result                                                |
| ---- | -------------------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| 1    | `Ctrl+Shift+N` → Algorithm topic             | —                                  | Templated page opens; caret on the title              |
| 2    | Tablet key: size up to Heading (or `Ctrl+4`) | Writes "Quick Sort"                | Heading-size ink, listed in the TOC                   |
| 3    | `Ctrl+2` (Body)                              | Writes the explanation             | Each pause commits a line onto the ruled lines        |
| 4    | Touchpad click to move the caret             | Upper-button lasso, or scratch-out | Select or delete words; new writing goes to the caret |
| 5    | Copy in VS Code → `Ctrl+Shift+C`             | —                                  | Highlighted code block                                |
| 6    | `Ctrl+T` (or tablet key 3)                   | Draws the dry run                  | True-size sketch below the code                       |
| 7    | `Ctrl+T`                                     | Writes notes                       | Back to normalized writing                            |
| 8    | `Ctrl+Shift+A` → C                           | Writes complexities                | Complexity callout                                    |
| 9    | `Ctrl+G`                                     | Writes test cases                  | Folded toggle                                         |
| 10   | `F11` (tablet key 4)                         | Lower button scrolls               | Full-page review; everything already saved            |

---

## 8. Functional requirements

Priority: **P0** = needed for the MVP (through Phase 4) · **P1** = Phases 5–6 · **P2** = nice to have.

### 8.1 Input model

| ID    | Requirement                                                                                                                                                                                                                                              | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| IN-01 | Pointer events with `pointerType === 'pen'` only ever produce ink, an eraser action or a lasso selection. They never click UI, focus elements or move the caret. This applies in Write and Free-draw modes; Hand mode (PN-03) is the explicit exception. | P0       |
| IN-02 | Mouse, touchpad and keyboard handle all pointing, clicking, selection, scrolling and commands.                                                                                                                                                           | P0       |
| IN-03 | Lower pen button (driver Pan/Scroll) scrolls the page and pans inside sketches.                                                                                                                                                                          | P0       |
| IN-04 | Holding the upper pen button (`buttons & 2`) while dragging draws a lasso that selects ink. Fallback: the driver sends `F13`, and the app treats `F13` key-down/key-up as the hold.                                                                      | P0       |
| IN-05 | Tablet keys: 1 = size up (`Ctrl+]`), 2 = size down (`Ctrl+[`), 3 = toggle free-draw (`Ctrl+T`), 4 = full page view (`F11`).                                                                                                                              | P0       |
| IN-06 | If a mouse-type pointer presses inside the writing strip, show a non-blocking banner saying the pen is not detected as a pen.                                                                                                                            | P0       |
| IN-07 | A hover dot follows the pen before contact. Its colour shows the mode: white = write, amber = free-draw, red = eraser.                                                                                                                                   | P0       |

### 8.2 Writing strip and normalization

| ID    | Requirement                                                                                                                                                                      | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| WS-01 | A writing strip sits across the bottom third of the window, with a guide baseline and x-height line for the current size level.                                                  | P0       |
| WS-02 | Auto-advance: once the pen passes ~75% of the strip width, the strip content slides left.                                                                                        | P0       |
| WS-03 | Commit triggers: a pause (default 900 ms, configurable); `Enter` commits as a new paragraph; `Shift+Enter` commits as a line break.                                              | P0       |
| WS-04 | `Space` while writing forces a word break. `Esc` clears the strip.                                                                                                               | P0       |
| WS-05 | Committed ink is inserted at the text caret.                                                                                                                                     | P0       |
| WS-06 | The normalization pipeline: smooth → detect scratch-out → find core zone → correct slant → split words → scale and baseline-snap → constant-width render (see SYSTEM_DESIGN §5). | P0       |
| WS-07 | Stroke width is fixed per size level and never scales with geometry.                                                                                                             | P0       |
| WS-08 | Scratch-out (dense zig-zag over existing ink words) deletes those words instead of committing ink.                                                                               | P0       |
| WS-09 | Calibration: on first launch the user writes one sentence three times; the app stores x-height, slant and word gap, and keeps refining them from committed lines.                | P0       |
| WS-10 | Uncommitted strip ink is saved as a draft every 200 ms and restored after a crash.                                                                                               | P0       |

### 8.3 Size levels

| ID    | Requirement                                                                                                                                                        | Priority |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| SZ-01 | Four levels: Small (0.35 × rule spacing, 1 line), Body (0.45, 1 line), Sub-heading (0.75, 2 lines), Heading (1.15, 3 lines).                                       | P0       |
| SZ-02 | `Ctrl+1`–`Ctrl+4` jump to a level; `Ctrl+]` / `Ctrl+[` step it. With a selection, they resize the selection; without one, they set the level for the next writing. | P0       |
| SZ-03 | Typed text uses the same four levels.                                                                                                                              | P0       |
| SZ-04 | Heading-level lines become TOC level 1, and Sub-heading lines TOC level 2.                                                                                         | P0       |

### 8.4 Ink words

| ID    | Requirement                                                                                                                                  | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| IW-01 | Each committed word is an inline node that wraps and reflows with the paragraph.                                                             | P0       |
| IW-02 | Typed words and ink words can be mixed on one line.                                                                                          | P0       |
| IW-03 | Ink words support touchpad selection, `Backspace`, cut, copy, paste and undo.                                                                | P0       |
| IW-04 | `Ctrl+Backspace` deletes the last word.                                                                                                      | P0       |
| IW-05 | Select two adjacent ink words + `Ctrl+J` joins them. Caret inside an ink word + `Space` splits it at the nearest gap.                        | P0       |
| IW-06 | Three pens with the same stroke thickness: `Alt+1` Pen, `Alt+2` Red pen, `Alt+3` Highlighter (see PN-01, replaces the earlier four colours). | P0       |

### 8.5 Free-draw mode

| ID    | Requirement                                                                                                                                                    | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FD-01 | `Ctrl+T` (or tablet key 3) toggles the mode. `Esc` exits.                                                                                                      | P0       |
| FD-02 | The pen draws at true size and position on the page. No normalization.                                                                                         | P0       |
| FD-03 | Drawing below the caret creates a sketch region between paragraphs. It grows downward in whole rule-line steps.                                                | P0       |
| FD-04 | Strokes starting over an existing block (code or text) anchor to that block and move with it.                                                                  | P0       |
| FD-05 | Shape assist: holding the pen still ~0.4 s at the end of a stroke snaps it to a line, arrow, rectangle or circle. Holding `Shift` disables it for that stroke. | P0       |
| FD-06 | Lassoed strokes can be moved, deleted, copied and pasted.                                                                                                      | P0       |

### 8.6 Erasing

| ID    | Requirement                                                        | Priority |
| ----- | ------------------------------------------------------------------ | -------- |
| ER-01 | Holding `Alt` while the pen moves erases whole strokes it touches. | P0       |
| ER-02 | `Ctrl+E` toggles a persistent eraser mode.                         | P0       |

### 8.7 Blocks

| ID    | Requirement                                                                                                                                             | Priority |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| BL-01 | Block types: Text, Code, Sketch region, Callout, Toggle, Divider. No other block types.                                                                 | P0       |
| BL-02 | Code block: CodeMirror 6 with syntax highlighting (C++, Rust, Python, Java, JS/TS, SQL, Go), line numbers, copy button, bracket matching, `Tab` indent. | P0       |
| BL-03 | `Ctrl+Shift+C` creates a code block and pastes the clipboard into it. Language: VS Code clipboard hint if readable → auto-detect → notebook default.    | P0       |
| BL-04 | Code blocks over 25 lines collapse with a "show all" bar.                                                                                               | P1       |
| BL-05 | Callout kinds: Key idea, Complexity, Edge case, Mistake, Note. `Ctrl+Shift+A` then K/C/E/M/N.                                                           | P0       |
| BL-06 | Toggle (`Ctrl+G`) folds its content. Divider (`Ctrl+D`).                                                                                                | P0       |
| BL-07 | `Alt+↑` / `Alt+↓` move the current block; `Ctrl+Shift+X` deletes it.                                                                                    | P0       |

### 8.8 Page and templates

| ID    | Requirement                                                                                                                        | Priority |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------- | -------- |
| PG-01 | Fixed register width (~760 px at 100%), centered, dark background, faint rules, margin line on the left.                           | P0       |
| PG-02 | Title and date are shown automatically at the top of the page.                                                                     | P0       |
| PG-03 | Templates: Algorithm topic, Rust concept, System design, Blank. `Ctrl+Shift+N`. Templates are stored in the database and editable. | P0       |
| PG-04 | Rule spacing is set per notebook (default 28 px).                                                                                  | P0       |

### 8.9 Organisation and navigation

| ID    | Requirement                                                                                         | Priority |
| ----- | --------------------------------------------------------------------------------------------------- | -------- |
| NV-01 | Sidebar tree: notebooks → sections → pages; create, rename, reorder (drag), delete to trash.        | P0       |
| NV-02 | `Ctrl+N` new page, `Ctrl+Tab` / `Ctrl+Shift+Tab` next/previous page.                                | P0       |
| NV-03 | `Ctrl+Q` quick switcher (fuzzy page search). `Ctrl+Q` must never quit the app.                      | P1       |
| NV-04 | ``Ctrl+` `` command palette listing every action.                                                   | P0       |
| NV-05 | `Ctrl+R` page TOC built from size levels.                                                           | P1       |
| NV-06 | `Ctrl+K` page links, with a backlinks list on each page.                                            | P1       |
| NV-07 | `Ctrl+F` find on page; `Ctrl+Shift+F` search all notebooks, with a callout-kind filter.             | P1       |
| NV-08 | `Ctrl+Shift+S` toggles the sidebar; `F11` full page view; `Ctrl+=` / `Ctrl+-` / `Ctrl+scroll` zoom. | P0       |
| NV-09 | Holding `Ctrl` for 1 s shows a cheat sheet of every shortcut.                                       | P0       |
| NV-10 | All shortcuts are rebindable.                                                                       | P1       |

### 8.10 Persistence and safety

| ID    | Requirement                                                                                                                | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| DB-01 | One SQLite database file in a user-chosen folder (default `C:\LocalNotes\sumi.db`).                                        | P0       |
| DB-02 | Every committed line, stroke group or block edit is one transaction. No save button.                                       | P0       |
| DB-03 | `Ctrl+S` creates a named checkpoint version.                                                                               | P0       |
| DB-04 | Page versions are kept on page leave and periodically while editing (max 50 per page). `Ctrl+H` opens history and restore. | P1       |
| DB-05 | Deleted pages go to trash for 30 days.                                                                                     | P0       |
| DB-06 | Daily database backup to `backups\`, keeping 14 copies.                                                                    | P0       |
| DB-07 | Export a page or notebook to Markdown + SVG, and to PDF.                                                                   | P1       |

### 8.11 Recognition and search

| ID    | Requirement                                                                                                                                      | Priority |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| RC-01 | After each commit, ink is recognized in the background with the offline Windows ink recognizer and stored as text. Ink stays the displayed form. | P1       |
| RC-02 | Recognized text is included in search.                                                                                                           | P1       |

---

### 8.12 Phase 7 · OneNote-style UX

Target look: OneNote desktop in dark mode with the OneMore code box (`docs/reference/`). See `DESIGN.md`.

**Layout**

| ID    | Requirement                                                                                                                                                                                                                                                                                                | Priority |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| UX-01 | Three panes: (1) notebooks with their sections, each section with a colour bar chosen from 8 muted colours, and "+ New Section"; (2) the page list of the selected section with "Add Page" and a sort control; (3) the page. Panes 1 and 2 are collapsible (`Ctrl+Shift+S`, `Ctrl+Shift+D`) and resizable. | P1       |
| UX-02 | Custom title bar (`decorations: false`, drag region) with app icon, back/forward buttons, a centered search box that opens search, and window controls. Windows 11 Mica where available, solid dark fallback.                                                                                              | P1       |
| UX-03 | Page header: large editable title, thin underline, created date and time in muted text.                                                                                                                                                                                                                    | P1       |
| UX-04 | Ruled page: red margin line, faint horizontal rules, first rule below the header. Rule style per page: Wide (default), College, Grid, None, from the palette.                                                                                                                                              | P1       |
| UX-05 | Back/forward page navigation (`Alt+←` / `Alt+→`) and recent pages in the quick switcher.                                                                                                                                                                                                                   | P1       |
| UX-06 | Page actions from the right-click menu and the palette: duplicate, move to another section, star ("revise later"); a "Starred" filter in the page list.                                                                                                                                                    | P2       |

**Pens and modes**

| ID    | Requirement                                                                                                                                                                                                                                                            | Priority |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| PN-01 | Exactly three pens with the same stroke thickness: Pen (default ink colour), Red pen, Highlighter (translucent yellow, drawn beneath ink). `Alt+1`, `Alt+2`, `Alt+3`.                                                                                                  | P0       |
| PN-02 | A slim pen bar at the top right of the page: three pens, eraser, current mode; mouse-clickable; active pen clearly highlighted.                                                                                                                                        | P1       |
| PN-03 | Two modes, Write and Hand. Write = current behaviour. Hand: the pen acts as a pointer — tap clicks, drag on the page pans/scrolls, press-and-hold then drag selects. `Ctrl+Shift+H`, a pen bar button, and a bindable command. Mode badge and hover dot show the mode. | P0       |

**Code blocks**

| ID    | Requirement                                                                                                                                                                                                                      | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| CB-01 | Slash menu: `/` at the start of a line opens a filterable block menu. `/cpp`, `/py`/`/python`, `/rust`/`/rs` + `Enter` create a code block in that language. Also `/code`, `/callout`, `/toggle`, `/divider`, `/todo`, `/image`. | P0       |
| CB-02 | OneMore-style code box: header with language name (click to change), copy, collapse; monospace; italic comments; soft border.                                                                                                    | P1       |
| CB-03 | VS Code colours: CodeMirror 6 + `@uiw/codemirror-theme-vscode` (`vscodeDark`) by default. VS Code clipboard `vscode-editor-data` may be used for language detection only; never store frozen HTML colours.                       | P1       |
| CB-04 | Pasting code outside a code block offers "Paste as code block" via a small inline prompt; `Ctrl+Shift+C` keeps working.                                                                                                          | P2       |

**Typography**

| ID    | Requirement                                                                                                                                                                                                                                                                                                            | Priority |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| TY-01 | All UI text uses Inter, bundled locally (`@fontsource-variable/inter`).                                                                                                                                                                                                                                                | P1       |
| TY-02 | Per-notebook font for typed text and titles: Inter, Baskerville Old Face (system via `local()`, Libre Baskerville fallback), Poppins, Roboto, Manrope, DM Sans, IBM Plex Sans, Lora, Source Serif 4, SF Pro Display (only if installed, never bundled). Code font: Cascadia Code (system) or JetBrains Mono (bundled). | P2       |
| TY-03 | Migration adds `notebooks.font_family` (default Inter) and `notebooks.code_font` (default Cascadia Code).                                                                                                                                                                                                              | P1       |

**Normalization**

| ID    | Requirement                                                                                                                                                                                                | Priority |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| NZ-01 | Body: baseline on a rule; x-height 45–50% of rule spacing; ascenders ≤ ~90% of the way to the rule above; descenders ≤ 30% of spacing below the baseline. Occasional overshoot is acceptable.              | P0       |
| NZ-02 | Automated test over all fixtures: for Body, ≥ 95% of normalized points inside [rule above, baseline + 0.30 × spacing]; Sub-heading and Heading baselines on rules and spanning exactly 2 and 3 rule lines. | P0       |
| NZ-03 | Visual check of three written lines against the rules (screenshot), plus a real-pen human check.                                                                                                           | P1       |

**Quality of life**

| ID    | Requirement                                                                                                                            | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| QL-01 | Paste an image (`Ctrl+V`) → image block stored as a BLOB in SQLite (`images` table), resizable with the mouse, exported with the page. | P1       |
| QL-02 | To-do checklist block (`/todo` or `[] `), toggled with the mouse or `Ctrl+Enter`.                                                      | P1       |
| QL-03 | Zoom presets: 100%, page width, `Ctrl+0` reset; zoom remembered per page.                                                              | P2       |
| QL-04 | First-run empty state teaching the 8 key shortcuts in one quiet panel, dismissible forever.                                            | P2       |
| QL-05 | ≤ 120 ms transitions for pane collapse and mode switches only.                                                                         | P2       |
| QL-06 | A brief "Saved" indicator in the status area after saving, never a popup.                                                              | P2       |
## 9. Non-functional requirements

| ID    | Requirement                          | Target                                                                            |
| ----- | ------------------------------------ | --------------------------------------------------------------------------------- |
| NF-01 | Pen touch to pixel                   | Next frame (≤ 16 ms at 60 Hz)                                                     |
| NF-02 | Strip line commit to visible on page | ≤ 30 ms                                                                           |
| NF-03 | Open a page with 500 ink words       | ≤ 100 ms                                                                          |
| NF-04 | Scroll and zoom                      | Display refresh rate, no dropped frames                                           |
| NF-05 | RAM                                  | ≤ 300 MB                                                                          |
| NF-06 | GPU                                  | Runs on the discrete NVIDIA GPU (4 GB VRAM); warns if it is on the integrated GPU |
| NF-07 | Data durability                      | Zero data loss on crash or force-quit after a commit                              |
| NF-08 | Offline                              | Works fully with no network                                                       |
| NF-09 | Start-up                             | Window interactive in ≤ 1.5 s                                                     |
| NF-10 | Performance overlay                  | `Ctrl+Shift+F12` shows FPS, input latency and commit time                         |

---

## 10. Build phases and gates

| Phase                             | Scope                                                                                                                                                                     | Gate (must pass before the next phase)                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0 · Pen and GPU spike            | Tauri shell, pen event test page, WebGPU live ink, NVIDIA GPU forced, fixture recorder, synthetic fixture generator, IN-01 test                                           | HS64 reads as `pen`, touchpad as `mouse`; upper button detected (or `F13` fallback); ink on the next frame; adapter shows NVIDIA; fixture recorder saves valid JSON |
| P1 · Database and shell           | SQLite schema + migrations, sidebar tree, register page, trash, backups                                                                                                   | Force-quit mid-edit loses nothing; backup file created; 1,000 pages load instantly                                                                                  |
| P2 · Typed editor                 | Tiptap blocks, four size levels, code blocks, callouts, toggle, divider, keymap, palette, cheat sheet, templates                                                          | Full Quick Sort page made from a template with the keyboard only; pasted code highlighted correctly                                                                 |
| P3 · Ink engine and writing strip | ink-core pipeline, calibration, ink words, scratch-out, eraser, lasso, colours, join/split                                                                                | Synthetic fixtures (and real ones once recorded) normalize to the same x-height within ±10%; identical stroke width at every size; commit ≤ 30 ms                   |
| P4 · Free-draw mode               | Sketch regions, anchoring over blocks, shape assist, copy/paste strokes                                                                                                   | Complete Quick Sort page including the dry run, made with no other app. **Switch from OneNote here.**                                                               |
| P5 · Find everything              | Recognition, FTS search, quick switcher, TOC, links, backlinks, history                                                                                                   | Searching a word only ever handwritten finds its page                                                                                                               |
| P6 · Polish and export            | Export, settings, key rebinding, trash/history screens, perf tuning                                                                                                       | DSA notebook exports and opens correctly in Obsidian and as PDF                                                                                                     |
| P7 · OneNote-style UX             | Three panes, title bar, page header, rule styles, three pens, Write/Hand modes, slash menu, OneMore code box, fonts, normalization containment, images, to-dos, zoom, QoL | Quick Sort page looks like the OneNote reference; NZ-02 containment test passes; Hand mode clicks/pans with the pen                                                 |

**Gate types.** Each gate has automated checks (tests, timings, lint) and human checks (real pen, feel, visuals). The build moves to the next phase once the automated checks pass. Human checks are queued in `PROGRESS.md` and done by the user; a phase is _Done_ only when both pass.

---

## 11. Parked for later

- **AI page structuring:** a shortcut sends the page outline and recognized text (not ink) to a cloud model (Gemini via Google AI Studio, or Groq). It returns suggested headings, callout grouping and reordering as an accept/reject preview, and never rewrites words. Needs RC-01 first. Local models are excluded (laptop too constrained).
- Revision mode: Key idea and Mistake callouts become flashcards.
- LeetCode URL chip per page.
- Wide pages for big system design diagrams.
- Read-only phone viewer from exported Markdown.

---

## 12. Success criteria

1. All DSA and Rust notes are written in Sumi instead of OneNote or paper.
2. No manual resizing of handwriting is ever needed.
3. No accidental pen clicks on UI in a full study session.
4. The performance overlay stays inside the NF targets during normal use.

---

## 13. Open decisions

| Decision                            | Default until decided    |
| ----------------------------------- | ------------------------ |
| Commit on pause vs keys only        | Pause (900 ms) plus keys |
| Default rule spacing                | 28 px                    |
| Show recognized text instead of ink | No, ink is always shown  |
