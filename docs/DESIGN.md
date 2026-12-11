# Sumi — Visual Design

The design authority for every screen. Design skills (Impeccable, Design Taste, Emil Design Eng, Unslop UI) work **inside** this document, not against it.

Since Phase 8 (**Sumi Atelier**), Sumi pairs the dense, keyboard-first Windows 11 desktop register layout (Mica title bar, three panes, ruled page, OneMore-style code box) with a cohesive dark ink-and-paper palette, Meta Astryx `<Theme>` tokens, bespoke SVG icons, and crisp 140–200 ms GPU-composited micro-transitions.

---

## 1. Direction

**An Obsidian & Dark Rag Paper notebook inside a native Windows 11 window.** The ruled paper sheet is the hero; the surrounding panes and title bar recede calmly so ink, code, and typed text carry the focus.

| Is                                                             | Is not                                       |
| -------------------------------------------------------------- | -------------------------------------------- |
| Calm, dense, fast, keyboard-first, mouse-friendly              | Marketing-style, airy, bloated               |
| Refined Iris accent used sparingly (`#9D86F0`)                 | Neon gradients, radial glows, glassmorphism  |
| Layered dark neutrals (`#0F1013` → `#16181D` → `#1B1D22`)      | Mismatched slate grays or cards inside cards |
| `Inter Variable` UI (`tabular-nums`); editorial serif title    | Decorative display type in chrome controls   |
| GPU-composited motion (`140–200 ms`, `prefers-reduced-motion`) | Bounces, parallax, or sluggish key toggles   |
| Windows 11 Mica backdrop on the title bar where available      | Translucent panels floating over content     |

---

## 2. Tokens

CSS custom properties in `app/src/app/tokens.css`, mapped into Tailwind v4 and mirrored into Meta Astryx `sumiTheme` (`app/src/theme/sumiTheme.ts`).

### Colour

| Token             | Value                       | Use                                                      |
| ----------------- | --------------------------- | -------------------------------------------------------- |
| `--bg-app`        | `#0F1013`                   | Obsidian Shell outer canvas & non-Mica fallback          |
| `--bg-titlebar`   | `rgba(15, 16, 19, 0.88)`    | Title bar (blends with Windows 11 Mica)                  |
| `--bg-pane1`      | `rgba(15, 16, 19, 0.88)`    | Notebook and section pane                                |
| `--bg-pane2`      | `#16181D`                   | Graphite Shelf (page list pane & Ink Desk tray)          |
| `--bg-page`       | `#1B1D22`                   | Dark Rag Paper (the centered 760 px register sheet)      |
| `--bg-raised`     | `#22252C`                   | Elevated Slate (Pen Dock, Palette, Slash Menu, Dialogs)  |
| `--bg-hover`      | `#272A33`                   | Hovered list rows and controls                           |
| `--bg-selected`   | `#2D303B`                   | Selected page / palette row                              |
| `--bg-code`       | `#14161A`                   | Code box body                                            |
| `--bg-code-head`  | `#1B1E24`                   | Code box header bar                                      |
| `--line`          | `#262932`                   | Hairline dividers and pane borders                       |
| `--line-strong`   | `#343846`                   | Elevated control borders and code box frame              |
| `--rule`          | `#253040`                   | Horizontal / grid ink rules on the paper                 |
| `--margin`        | `#8F2E37`                   | Left vertical margin line (sumi crimson)                 |
| `--text`          | `#ECEAE4`                   | Warm Washi Ink (primary text & default ink, >11:1)       |
| `--text-muted`    | `#A4A7B2`                   | Secondary text, created date                             |
| `--text-faint`    | `#8C909E`                   | Placeholders, keycaps, metadata (≥ 4.5:1 on dark panels) |
| `--accent`        | `#9D86F0`                   | Refined Iris: focus rings, active pen, selection bar     |
| `--accent-hover`  | `#AE9AF5`                   | Primary button hover state                               |
| `--accent-subtle` | `rgba(157, 134, 240, 0.14)` | Active tool/chip subtle fill                             |
| `--ink-pen`       | `#ECEAE4`                   | Pen                                                      |
| `--ink-red`       | `#F07679`                   | Red pen                                                  |
| `--ink-highlight` | `rgba(245, 215, 110, 0.3)`  | Highlighter (drawn beneath ink)                          |
| `--mode-write`    | `#ECEAE4`                   | Write mode hover dot and badge                           |
| `--mode-hand`     | `#6EA8FE`                   | Hand mode hover dot and badge                            |
| `--mode-draw`     | `#F0B35A`                   | Free-draw hover dot and badge                            |
| `--mode-erase`    | `#F07679`                   | Eraser hover dot and badge                               |
| `--selection`     | `rgba(157, 134, 240, 0.22)` | Selection fill                                           |
| `--saved`         | `#76C38E`                   | "Saved" indicator & copy confirmation                    |

Section colour bars (3 × 18 px rounded bar):

`#C2706A` red · `#D19A5B` orange · `#CDBB63` yellow · `#7FBF8E` green · `#5FAFAF` teal · `#6EA8FE` blue · `#9C86D9` purple · `#C27BA0` pink

Callouts (opaque `var(--bg-page)` base with layered 6% tint so register rules do not bleed through, 3 px left border): Key idea `#6EA8FE`, Complexity `#9D86F0`, Edge case `#F0B35A`, Mistake `#F07679`, Note `#A4A7B2`.

Contrast: body text and ink on `--bg-page` exceed 11:1; muted and faint text clear 4.5:1.

### Type

| Token                  | Value                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| UI font                | `"Inter Variable", "Segoe UI Variable Text", "Segoe UI", sans-serif` (bundled, TY-01)     |
| Page title display     | `"Source Serif 4", Georgia, serif` by default, or per-notebook `--font-page` when chosen  |
| Page text font         | Per notebook (TY-02), default Inter                                                       |
| Code font              | Per notebook: `"Cascadia Code"` (system) or `"JetBrains Mono"` (bundled), then `Consolas` |
| UI sizes               | 12 / 13 / 14 px; `tabular-nums` for dates, line counts, zoom %, and keycaps               |
| Page title             | 32 px / 500, tracking `-0.02em`                                                           |
| Typed text on the page | Body 16 px; Small 13 px; Sub-heading 22 px / 600; Heading 30 px / 600                     |
| Code                   | 13.5 px, line height 1.55; italic comments & functions; `#C586C0` preprocessor directives |

Typed text sits on the same rules as ink: line height = rule spacing (`28 px` at 100% zoom for Wide).

### Space and shape

| Token         | Value                                                                            |
| ------------- | -------------------------------------------------------------------------------- |
| Spacing scale | 4, 8, 12, 16, 24, 32 px                                                          |
| Radius        | 6 px (controls, list rows, code box), 8 px (popovers, callouts), 10 px (dialogs) |
| Title bar     | 40 px tall                                                                       |
| Pane 1 width  | 240 px, resizable 180–360 px, collapsible (`Ctrl+Shift+S`)                       |
| Pane 2 width  | 260 px, resizable 200–400 px, collapsible (`Ctrl+Shift+D`)                       |
| List row      | 32 px tall                                                                       |
| Page width    | 760 px at 100% zoom (`mx-auto` clamped inside narrow viewports)                  |
| Page padding  | 84 px left (margin line at 60 px), 36 px right                                   |
| Rule spacing  | Wide 28 px · College 24 px · Grid 24 px squares · None                           |

---

## 3. Components

| Component          | Spec                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title bar          | 40 px Obsidian Shell; app icon, pane/back/forward SVG icons, truncated title, dead-center search trigger with `Ctrl+Shift+F` keycap, 46 px caption controls             |
| Notebook pane      | Notebook dropdown popover, 3 × 18 px section colour bars, "+ New section", footer Astryx `StatusDot` save indicator + Trash/Settings icons                              |
| Page list pane     | Graphite Shelf; borderless-until-hover header cluster (`New page`, Starred filter, Sort select), 32 px rows with 2 px iris bar on selected row                          |
| Page header        | 32 px editable display title; 340 px tapered underline; `tabular-nums` created date and time                                                                            |
| Floating Pen Dock  | Elevated Slate toolbar (`36 px`), custom SVG nib/highlighter/eraser/hand icons, iris active ring/tint, segmented Write/Hand switch                                      |
| Ink Desk (Strip)   | Recessed Graphite Shelf drafting tray, margin alignment tick, baseline + dashed x-height guide, `12 px` craft label, ink selectors, mode badge, imperative commit pulse |
| Code box           | `#14161A` body, `#1B1E24` 32 px header with language pill, `tabular-nums` line count, Copy button (`Copied` check state), Collapse toggle, VS Code Dark+ + `#C586C0`    |
| Callout            | Single integrated header pill (`[Icon] Kind ▾`) with invisible `<select>` overlay; opaque paper-tinted fill preventing rule bleed                                       |
| Overlays & Dialogs | Unified `AtelierModal` (`22252C`, subtle top highlight, Tab focus trap, Esc close) and `AtelierKeycap` (`tabular-nums`, friendly key glyphs like `Alt+←`, `Esc`, `⌫`)   |
| History modal      | Two-column split: version list on left, live formatted snapshot preview pane on right                                                                                   |
| Cheat sheet        | Full-window Obsidian overlay (`rgba(15, 16, 19, 0.94)`), 3-column bento cards, dismissed on `Ctrl` release                                                              |

---

## 4. Motion and Accessibility

- **Motion curve**: `--ease-atelier: cubic-bezier(0.22, 1, 0.36, 1)`.
- **Durations**: `140 ms` controls/popovers/hover/press (`scale(0.97)`), `160 ms` pane collapse & mode colour fade, `180 ms` dialog entrance (`atelier-dialog-in`), `260 ms` Ink Desk commit pulse (`atelier-commit-pulse`).
- **Reduced motion**: `@media (prefers-reduced-motion: reduce)` collapses all `--dur-*` tokens, keyframes, and transitions to `0 ms`.
- **Keyboard focus**: `@layer base` `:focus-visible` uses a `2 px` `--accent` outline; bare inputs inside bordered wrappers use `focus-within` on the container instead of double outlines.

---

## 5. Light theme

Not in scope. Do not build it.
