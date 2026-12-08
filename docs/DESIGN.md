# Sumi — Visual Design

The design authority for every screen. Design skills (Impeccable, Taste, Web design guidelines) work **inside** this document, not against it.

Since Phase 7 the target is a **native-feeling Windows 11 notebook in the style of OneNote desktop (dark mode)**, with a OneMore-style code box. Reference screenshots live in `docs/reference/` (`onenote-quicksort.png`, `onenote-backtracking.png`) when present.

---

## 1. Direction

**A dark, quiet register inside a native Windows 11 window.** The page is the hero; the three panes and the title bar are calm, flat and dense, like OneNote. It should feel like a desktop app next to OneNote and VS Code, not a web dashboard.

| Is                                                   | Is not                                      |
| ---------------------------------------------------- | ------------------------------------------- |
| Calm, dense, fast, keyboard-first, mouse-friendly    | Marketing-style, airy, animated             |
| One accent colour used sparingly                     | Gradients, glows, glassmorphism             |
| Flat surfaces separated by 1 px lines                | Cards inside cards, drop shadows everywhere |
| Inter for UI; per-notebook font for page text        | Decorative display type in the UI           |
| Motion only for pane collapse and mode switch ≤120ms | Decorative motion, bounces, parallax        |
| Mica window backdrop where available                 | Translucent panels inside the window        |

---

## 2. Tokens

CSS custom properties in `app/src/app/tokens.css`, mapped into Tailwind.

### Colour

| Token             | Value                    | Use                                                 |
| ----------------- | ------------------------ | --------------------------------------------------- |
| `--bg-titlebar`   | `#1C1C1C` (Mica if on)   | Title bar                                           |
| `--bg-pane1`      | `#1F1F1F`                | Notebook and section pane                           |
| `--bg-pane2`      | `#242424`                | Page list pane                                      |
| `--bg-page`       | `#1E1E1E`                | The register page                                   |
| `--bg-raised`     | `#2B2B2B`                | Palette, menus, pen bar, strip, dialogs             |
| `--bg-hover`      | `#2F2F2F`                | Hovered list rows                                   |
| `--bg-selected`   | `#383838`                | Selected page / section row                         |
| `--bg-code`       | `#181818`                | Code box body (VS Code Dark editor background)      |
| `--bg-code-head`  | `#252526`                | Code box header bar                                 |
| `--line`          | `#333333`                | Dividers, pane borders, code box border             |
| `--rule`          | `#2A2D33`                | Horizontal ruled lines                              |
| `--margin`        | `#7A3036`                | Left margin line (muted red, like a register)       |
| `--text`          | `#E6E6E3`                | Primary text, default ink                           |
| `--text-muted`    | `#A0A0A0`                | Secondary text, created date                        |
| `--text-faint`    | `#6B6B6B`                | Placeholders, hints                                 |
| `--accent`        | `#B48EF2`                | Focus, selection, active pen (OneNote purple, calm) |
| `--ink-pen`       | `#E6E6E3`                | Pen                                                 |
| `--ink-red`       | `#F2777A`                | Red pen                                             |
| `--ink-highlight` | `#F5D76E` at 30% opacity | Highlighter (drawn beneath ink)                     |
| `--mode-write`    | `#E6E6E3`                | Write mode hover dot and badge                      |
| `--mode-hand`     | `#6EA8FE`                | Hand mode hover dot and badge                       |
| `--mode-draw`     | `#F2B35B`                | Free-draw hover dot and badge                       |
| `--mode-erase`    | `#F2777A`                | Eraser hover dot and badge                          |
| `--selection`     | `#B48EF2` at 22% opacity | Selection fill                                      |
| `--saved`         | `#7FBF8E`                | "Saved" indicator text                              |

Section colour bars (pick one per section, 4 px wide, full row height):

`#C2706A` red · `#D19A5B` orange · `#CDBB63` yellow · `#7FBF8E` green · `#5FAFAF` teal · `#6EA8FE` blue · `#9C86D9` purple · `#C27BA0` pink

Callout borders (3 px left border, 6% tint): Key idea `#6EA8FE`, Complexity `#B48EF2`, Edge case `#F2B35B`, Mistake `#F2777A`, Note `#A0A0A0`.

Contrast: body text and ink on `--bg-page` at least 7:1; muted text at least 4.5:1.

### Type

| Token                  | Value                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| UI font                | `"Inter Variable", "Segoe UI Variable Text", "Segoe UI", sans-serif` (bundled, TY-01)     |
| Page text font         | Per notebook (TY-02), default Inter                                                       |
| Code font              | Per notebook: `"Cascadia Code"` (system) or `"JetBrains Mono"` (bundled), then `Consolas` |
| UI sizes               | 12 / 13 / 14 px; pane headers 14 px / 600                                                 |
| Page title             | 28 px / 500, page font                                                                    |
| Typed text on the page | Body 16 px; Small 13 px; Sub-heading 22 px / 600; Heading 30 px / 600                     |
| Code                   | 13.5 px, line height 1.55; comments italic                                                |

Typed text sits on the same rules as ink: line height = rule spacing (28 px at 100% zoom for Wide).

### Space and shape

| Token         | Value                                                          |
| ------------- | -------------------------------------------------------------- |
| Spacing scale | 4, 8, 12, 16, 24, 32 px                                        |
| Radius        | 4 px (controls, list rows), 6 px (code box, callouts, palette) |
| Title bar     | 40 px tall                                                     |
| Pane 1 width  | 240 px, resizable 180–360 px, collapsible (`Ctrl+Shift+S`)     |
| Pane 2 width  | 260 px, resizable 200–400 px, collapsible (`Ctrl+Shift+D`)     |
| List row      | 32 px tall                                                     |
| Page width    | 760 px at 100% zoom (page-width zoom fills the pane)           |
| Page padding  | 72 px left (margin line at 56 px), 32 px right                 |
| Rule spacing  | Wide 28 px · College 24 px · Grid 24 px squares · None         |

### Reference observations (from the user's OneNote screenshots, 2026-12-08)

- Title bar and pane 1 share one near-black surface with a faint purple tint (`#110D18`, Mica on Windows 11). The title bar shows the app icon, back/forward, then the page title ("Quick Sort - Sumi"), a centered 460 px search box with a 1 px `#3A3A3A` border, and window controls at the far right. No ribbon/menu row in Sumi (keyboard-first); the palette replaces it.
- Pane 1: a hamburger button at the top collapses the panes; notebook row has a coloured notebook icon, chevron and name; section rows have a short rounded colour pill (4 × 18 px, radius 2 px) at the left, selected row `#2A2A2A` with bold text; "+ New Section" below; pinned footer row at the bottom.
- Pane 2 (`#2B2B2B`): an outlined "Add Page" button (icon + label, 1 px `#4A4A4A` border, 4 px radius) and a sort icon button on the same row; page rows 32 px, selected row `#3A3A3A` with semibold text, others regular.
- Page (`#212121`): the red margin line (`#8B1E24`, 1 px) runs the full page height including the header, about 60 px from the page's left edge. Rules are thin blue-grey lines (`#22344A`), about 27 px apart at 100% zoom, starting just below the header.
- Page header: title ~30 px, light weight (300–400), starts just right of the margin line; a thin `#4A4A4A` underline spans under the title and date (~340 px); date and time on one line in `#A0A0A0`, separated by a wide gap ("Tuesday, December 8, 2026 12:08 AM").
- Top right of the page area: a small search icon button and an expand (full page) icon button; Sumi puts the pen bar to their left.
- Code box: full content width; header bar `#3B3A39` with the bold label (language name), body `#1E1E1E`, 1 px `#5A5A5A` border, no visible radius; Cascadia Code; VS Code Dark+ colours (keywords `#569CD6`, functions italic `#DCDCAA`, comments italic, numbers `#B5CEA8`, strings `#CE9178`, preprocessor `#C586C0`); long lines wrap.

## These observations override the token values above where they differ: `--bg-titlebar`/`--bg-pane1` `#110D18`, `--bg-pane2` `#2B2B2B`, `--bg-page` `#212121`, `--bg-selected` `#3A3A3A`, `--rule` `#22344A`, `--margin` `#8B1E24`, `--bg-code` `#1E1E1E`, `--bg-code-head` `#3B3A39`, code border `#5A5A5A`.

## 3. Layout

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ ◆  ←  →          [ 🔍 Search                         ]          —  ▢  ✕ │  title bar (drag region)
├───────────────┬────────────────┬─────────────────────────────────────────┤
│ DSA Notebook ▾│ Add Page  ⇅    │                     [✎ ✎ ▮ ⌫ | Write]  │  pen bar (top right)
│ ▌Sorting      │ Quick Sort     │  Quick Sort                              │
│ ▌Backtracking │ Merge Sort     │  ───────────────────                     │
│ ▌Graphs       │ Heap Sort      │  Monday, 8 December 2026  14:05          │
│ + New Section │ ☆ Starred      │ ┃────────────────────────────────────── │  ruled page with red margin
│               │                │ ┃ ink and typed text on rules            │
│               │                │ ┃ ┌ C++ ─────────────── ⧉  ▾ ┐            │  code box
│               │                │ ┃ │ code                      │            │
│               │                │ ├──────────────────────────────────────── │
│               │                │ │ Writing strip    [Body · Write]  Saved │
└───────────────┴────────────────┴─────────────────────────────────────────┘
```

- Pane 1: notebook switcher at the top, sections below with their colour bar, "+ New Section" at the bottom.
- Pane 2: "Add Page" button and sort control (manual, created, modified, title), page rows with title only; starred pages show a small star; a "Starred" filter.
- Pane 3: page header (title, thin underline, created date and time), ruled area, writing strip at the bottom.
- Full page view (`F11`) collapses panes 1 and 2.

---

## 4. Components

| Component       | Spec                                                                                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title bar       | 40 px; app icon, back/forward (disabled when no history), centered 420 px search box that opens Search (`Ctrl+Shift+F`), window controls 46 px wide (close hover `#C42B1C`)                                      |
| Section row     | 32 px; 4 px colour bar at the left; selected row `--bg-selected`; right-click menu: rename, colour, delete                                                                                                       |
| Page row        | 32 px; title ellipsised; selected `--bg-selected` with a 2 px `--accent` left bar; right-click: duplicate, move, star, delete                                                                                    |
| Page header     | Title 28 px editable inline; 1 px `--line` underline 240 px wide; date and time 12 px `--text-muted`                                                                                                             |
| Pen bar         | `--bg-raised`, 6 px radius, 32 px tall; buttons 28 px: Pen, Red pen, Highlighter, Eraser, divider, mode toggle (Write/Hand); active pen has an `--accent` ring                                                   |
| Writing strip   | `--bg-raised`; guide baseline in `--line`; x-height guide dashed in `--rule`; mode badge `Body · Write`; "Saved" indicator at the right                                                                          |
| Mode badge      | 12 px label, pill with a 1 px border in the mode colour                                                                                                                                                          |
| Hover dot       | 6 px circle in the mode colour, 60% opacity                                                                                                                                                                      |
| Code box        | OneMore style: `--bg-code` body, 1 px `--line` border, 6 px radius; 28 px `--bg-code-head` header with language name (click to change), copy and collapse buttons; VS Code Dark+ syntax colours; italic comments |
| Slash menu      | `--bg-raised`, 280 px wide, under the caret; rows 28 px with an icon, name and alias (`/cpp`); filter as you type                                                                                                |
| Paste prompt    | Inline chip under the caret: "Paste as code block?  Enter / Esc"                                                                                                                                                 |
| Callout         | 3 px left border in the kind colour; kind label 12 px `--text-muted` above the content                                                                                                                           |
| Toggle          | Chevron 12 px; summary line uses the paragraph's size level                                                                                                                                                      |
| To-do           | 16 px checkbox, 4 px radius, `--accent` when checked; checked text `--text-muted` with strike-through                                                                                                            |
| Image block     | Centered, max page width; 1 px `--line` border on hover; resize handle at the bottom right (mouse only)                                                                                                          |
| Divider         | 1 px `--line`, full page width, takes one rule line                                                                                                                                                              |
| Sketch region   | No border; a faint 1 px dashed outline only while free-draw mode is on                                                                                                                                           |
| Command palette | 560 px wide, centered, top 20%; fuzzy search; shortcut shown on the right of each row                                                                                                                            |
| Dialogs         | `--bg-raised`, 1 px `--line` border, 8 px radius, 16 px padding, focus trapped, Esc closes                                                                                                                       |
| Cheat sheet     | Full-window overlay at 92% `--bg-pane1`; shortcuts grouped like PRD §8; dismissed on `Ctrl` release                                                                                                              |
| Empty state     | One quiet panel on the empty page with the 8 key shortcuts, "Don't show again" link                                                                                                                              |
| Perf overlay    | Monospace 12 px at the top right: FPS, pen latency p50/p95, commit p95                                                                                                                                           |

---

## 5. States and feedback

- Saving: a small "Saved" text (`--saved`, 12 px) appears in the strip status area for 1.5 s after a save. Failures show a banner.
- Focus is always visible: a 2 px `--accent` outline on keyboard focus.
- Selected ink: `--selection` fill behind the words; lassoed strokes get a 1 px `--accent` dashed bounding box.
- Mode changes: badge, hover dot and pen bar update within one frame; a 120 ms colour transition only.
- Pane collapse: 120 ms width transition; no other animation in the app.

---

## 6. Light theme

Not in scope. Do not build it.
