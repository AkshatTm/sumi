# Sumi — Visual Design

The design authority for every screen. Design skills (Impeccable, Taste) work **inside** this document, not against it.

---

## 1. Direction

**A dark, quiet register.** The page is the hero; the interface steps back. It should feel like writing in a good notebook at night, not like using a dashboard.

| Is                                         | Is not                                      |
| ------------------------------------------ | ------------------------------------------- |
| Calm, dense, fast, keyboard-first          | Marketing-style, airy, animated             |
| One accent colour used sparingly           | Gradients, glows, glassmorphism             |
| Flat surfaces separated by 1 px lines      | Cards inside cards, drop shadows everywhere |
| System fonts                               | Web fonts, decorative type                  |
| Motion only to explain a change (≤ 120 ms) | Decorative motion, bounces, parallax        |

---

## 2. Tokens

Define these as CSS custom properties in `app/src/app/tokens.css` and map them into Tailwind.

### Colour

| Token             | Value                    | Use                                           |
| ----------------- | ------------------------ | --------------------------------------------- |
| `--bg-app`        | `#0E0F11`                | Window background, sidebar                    |
| `--bg-page`       | `#141518`                | The register page                             |
| `--bg-raised`     | `#1B1D21`                | Palette, menus, strip                         |
| `--bg-code`       | `#101114`                | Code blocks                                   |
| `--line`          | `#25282D`                | Dividers, borders                             |
| `--rule`          | `#1E2126`                | Ruled lines on the page                       |
| `--margin`        | `#3A2326`                | Left margin line (muted red, like a register) |
| `--text`          | `#E6E6E3`                | Primary text, default ink                     |
| `--text-muted`    | `#8B8F96`                | Secondary text                                |
| `--text-faint`    | `#5A5E66`                | Placeholders, hints                           |
| `--accent`        | `#6EA8FE`                | Focus, selection, active item; blue ink       |
| `--ink-white`     | `#E6E6E3`                | Ink colour 1                                  |
| `--ink-blue`      | `#6EA8FE`                | Ink colour 2                                  |
| `--ink-red`       | `#F2777A`                | Ink colour 3 (mistakes)                       |
| `--ink-highlight` | `#F5D76E` at 28% opacity | Highlighter                                   |
| `--mode-draw`     | `#F2B35B`                | Free-draw hover dot and badge                 |
| `--mode-erase`    | `#F2777A`                | Eraser hover dot and badge                    |
| `--selection`     | `#6EA8FE` at 22% opacity | Selection fill                                |

Callout borders (3 px left border, no fill or a 6% tint):

| Kind       | Colour    |
| ---------- | --------- |
| Key idea   | `#6EA8FE` |
| Complexity | `#B48EF2` |
| Edge case  | `#F2B35B` |
| Mistake    | `#F2777A` |
| Note       | `#8B8F96` |

Contrast: body text and ink on `--bg-page` must be at least 7:1; muted text at least 4.5:1.

### Type

| Token                  | Value                                                                 |
| ---------------------- | --------------------------------------------------------------------- |
| UI font                | `"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`         |
| Code font              | `"Cascadia Code", "Cascadia Mono", Consolas, monospace`               |
| UI sizes               | 12 / 13 / 14 px                                                       |
| Typed text on the page | Body 16 px; Small 13 px; Sub-heading 22 px / 600; Heading 30 px / 600 |
| Code                   | 13.5 px, line height 1.55                                             |

Typed text sits on the same rules as ink: line height = rule spacing (28 px at 100% zoom).

### Space and shape

| Token             | Value                                                  |
| ----------------- | ------------------------------------------------------ |
| Spacing scale     | 4, 8, 12, 16, 24, 32 px                                |
| Radius            | 6 px (controls), 8 px (code blocks, callouts, palette) |
| Page width        | 760 px at 100% zoom                                    |
| Page side padding | 56 px left (margin line at 40 px), 32 px right         |
| Sidebar width     | 260 px, resizable 200–360 px                           |
| Strip height      | 33% of window height, minimum 220 px                   |

---

## 3. Layout

```text
┌──────────────┬──────────────────────────────────────────────┐
│ Sidebar      │                Page (760 px)                 │
│ Notebooks    │  Quick Sort                    08 Dec 2026   │
│  Sections    │  ─────────────────────────────────────────── │
│   Pages      │  ink and typed text on rules                 │
│              │  code block                                  │
│              │  sketch region                               │
│              ├──────────────────────────────────────────────┤
│              │ Writing strip      [Body · Write]   guide    │
└──────────────┴──────────────────────────────────────────────┘
```

- Full page view (`F11`): the sidebar hides, the page stays centered, the strip stays.
- No top toolbar. Everything is reached through the keyboard, the command palette (``Ctrl+` ``) and the cheat sheet.
- A thin status line (24 px) at the bottom of the sidebar shows the notebook, save state ("Saved" / "Saving…") and the perf overlay toggle hint.

---

## 4. Components

| Component       | Spec                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Sidebar item    | 28 px tall; active item has `--bg-raised` and a 2 px `--accent` left bar; drag handle only on hover                       |
| Writing strip   | `--bg-raised`; guide baseline in `--line`; x-height guide dashed in `--rule`; mode badge at the top right: `Body · Write` |
| Mode badge      | 12 px uppercase-free label, pill with a 1 px border in the mode colour                                                    |
| Hover dot       | 6 px circle in the mode colour, 60% opacity                                                                               |
| Code block      | `--bg-code`, 8 px radius, 1 px `--line` border; language label and copy button appear on hover at the top right           |
| Callout         | 3 px left border in the kind colour; kind label 12 px `--text-muted` above the content                                    |
| Toggle          | Chevron 12 px; summary line uses the paragraph's size level                                                               |
| Divider         | 1 px `--line`, full page width, takes one rule line                                                                       |
| Sketch region   | No border; a faint 1 px dashed outline only while free-draw mode is on                                                    |
| Command palette | 560 px wide, centered, top 20%; fuzzy search; shortcut shown on the right of each row                                     |
| Cheat sheet     | Full-window overlay at 92% `--bg-app`; shortcuts grouped like PRD §8; dismissed on `Ctrl` release                         |
| Banners         | One line at the top of the page area; info uses `--accent`, warning uses `--mode-draw`; dismissible                       |
| Perf overlay    | Monospace 12 px at the top right: FPS, pen latency p50/p95, commit p95                                                    |

---

## 5. States and feedback

- Saving is silent. Only failures show a banner.
- Empty notebook: one line of `--text-muted` text: "Press Ctrl+N for a new page, or Ctrl+Shift+N for a template."
- Focus is always visible: a 2 px `--accent` outline on keyboard focus.
- Selected ink: `--selection` fill behind the words; lassoed strokes get a 1 px `--accent` dashed bounding box.

---

## 6. Light theme

Not in scope. Do not build it.
