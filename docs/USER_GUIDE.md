# Sumi User Guide

This guide walks through everyday tasks. For every shortcut see [`KEYBOARD_SHORTCUTS.md`](KEYBOARD_SHORTCUTS.md). Hold `Ctrl` for one second at any time to see the cheat sheet, or press `` Ctrl+` `` to open the command palette and search every action by name.

Sumi's design assumes you write with a pen tablet in one hand and use the keyboard and touchpad with the other. Everything also works from the keyboard and mouse alone, except handwriting.

## Setting up

1. Launch Sumi. A six-step welcome tour covers where your notes live, the pen and its modes, handwriting calibration and the notebook font. Reopen it with **Show Welcome Tour** (`Ctrl+Alt+/`).
2. Check that the pen is detected. Move the pen over the page: a small hover dot should follow it. If you press a mouse-type pointer inside the writing strip, Sumi shows a banner saying the pen was not detected as a pen; check the tablet driver settings.
3. Calibrate your handwriting with **Calibrate Handwriting** (`Ctrl+Alt+C`). Write the sample sentence three times. Sumi stores your x-height, slant and word gap and keeps refining them as you write.

## Notebooks, sections and pages

The window has three panes, like OneNote:

1. **Notebooks and sections** on the left. Each section has a colour bar chosen from eight muted colours.
2. **Page list** for the selected section, with **Add Page** and a sort control (manual, date created, date modified, title).
3. **The page** itself, with an editable title and the created date and time.

Toggle the first pane with `Ctrl+Shift+S` and the page list with `Ctrl+Shift+D`. Both panes can be resized by dragging their edges. `F11` toggles full page view.

Useful page actions, all in the right-click menu and the palette:

- **New page** `Ctrl+N`, or **New page from template** `Ctrl+Shift+N` (Algorithm topic, Rust concept, System design, Blank). Templates are stored in the database and can be edited.
- **Duplicate** `Ctrl+Alt+D`, **Move to section** `Ctrl+Alt+M`.
- **Star** a page to revise it later `Ctrl+Alt+S`, and filter the page list to starred pages with `Ctrl+Alt+F`.
- **Next / previous page** `Ctrl+Tab` and `Ctrl+Shift+Tab`. **Back / forward** through your page history with `Alt+Left` and `Alt+Right`.

Pages are saved continuously; there is no save button. A brief "Saved" indicator appears in the status area after each save. `Ctrl+S` creates a named checkpoint version.

Choose a rule style for the current page from the palette: **Rule Style: Wide** (default), **College**, **Grid** or **None**.

## Writing with the pen

The **writing strip** sits across the bottom of the window with a baseline and an x-height guide for the current size level.

1. Write a line in the strip. When the pen passes about 75% of the strip width, the content slides left so you can keep writing.
2. Pause for about a second (the pause is adjustable in Settings), press `Enter` to commit as a new paragraph, or `Shift+Enter` to commit as a line break.
3. The line is smoothed, deskewed, split into words and snapped onto the rules. Each word becomes an inline element that wraps and reflows with the paragraph, and you can mix typed and handwritten words on one line.

While writing:

- `Space` forces a word break. `Escape` clears the strip.
- A dense zig-zag over existing ink words (scratch-out) deletes them.
- `Ctrl+Backspace` deletes the last word.
- Select two adjacent ink words with the touchpad and press `Ctrl+J` to join them. With the caret in an ink word, `Space` splits it at the nearest gap.
- Uncommitted strip ink is saved as a draft every 200 ms and is restored after a crash.

### Size levels

Four levels apply to both ink and typed text: **Small**, **Body**, **Sub-heading** and **Heading**. Jump with `Ctrl+1` to `Ctrl+4` or step with `Ctrl+]` and `Ctrl+[`. With a selection the shortcut resizes the selection; without one it sets the level for the next thing you write. Sub-heading and Heading lines span 2 and 3 rule lines and appear in the table of contents (`Ctrl+R`).

Stroke width is fixed for each size level. Pressure does not change it.

### Write mode and Hand mode

- **Write mode** (default): the pen only inks, erases or lassos. It never clicks or moves the caret, so a resting palm or a stray tap cannot disturb your page. Use the mouse or touchpad to point.
- **Hand mode** (`Ctrl+Shift+H`, or the pen bar button): the pen becomes a pointer. Tap to click, drag to pan, press and hold then drag to select. Switch back to Write mode when you want to ink.

A mode badge and the hover dot colour show the current mode: white for write, amber for free-draw, red for eraser.

### Pens, eraser and lasso

- Three pens share the same stroke thickness: **Pen** `Alt+1`, **Red pen** `Alt+2` and **Highlighter** `Alt+3` (translucent yellow, drawn beneath ink). The pen bar at the top right of the page lets you pick them with the mouse.
- **Eraser**: hold `Alt` while moving the pen to erase whole strokes it touches, or press `Ctrl+E` for a persistent eraser mode.
- **Lasso**: hold the upper pen button while dragging to select ink. If your tablet driver sends `F13` for that button, Sumi treats holding `F13` the same way.
- The lower pen button scrolls the page and pans inside sketches, when the driver maps it to pan or scroll.
- Tablet keys can be mapped in the tablet driver to `Ctrl+]` (size up), `Ctrl+[` (size down), `Ctrl+T` (free-draw) and `F11` (full page).

## Free-draw and shapes

Press `Ctrl+T` to switch to free-draw; `Escape` exits it. In this mode the pen draws at true size and position with no normalization, which suits diagrams and recursion trees.

- Drawing below the caret creates a **sketch region** between paragraphs. It grows downward in whole rule-line steps and shows a dashed border only while you draw.
- A stroke that starts over a code or text block is anchored to that block and moves with it, for example when you press `Alt+Up` or `Alt+Down`.
- **Shape assist**: hold the pen still for about 0.4 seconds at the end of a stroke and it snaps to a line, arrow, rectangle or ellipse. Hold `Shift` while drawing to skip the snap for that stroke.
- Lasso a group of strokes to move, copy, paste or delete them. `Ctrl+Z` undoes any of these.

## Typed blocks

Block types are text, code, sketch, callout, toggle, divider, to-do and image.

- **Callouts**: press `Ctrl+Shift+A`, then `K` (Key idea), `C` (Complexity), `E` (Edge case), `M` (Mistake) or `N` (Note).
- **Toggle**: `Ctrl+G` inserts a block that folds its content.
- **Divider**: `Ctrl+D`.
- **Move a block** with `Alt+Up` and `Alt+Down`, **delete it** with `Ctrl+Shift+X`.

### Code boxes and the slash menu

Type `/` at the start of a line to open the slash menu and filter it as you type. `/cpp`, `/py` or `/python`, and `/rust` or `/rs` followed by `Enter` create a code block in that language. The menu also offers `/code`, `/callout`, `/toggle`, `/divider`, `/todo` and `/image`.

Code boxes use CodeMirror 6 with the VS Code Dark+ colours and support C++, Rust, Python, Java, JavaScript and TypeScript, SQL and Go. The header shows the language (click it to change it) with copy and collapse buttons. Blocks longer than 25 lines collapse behind a "show all" bar.

To paste code, press `Ctrl+Shift+C`. Sumi reads the clipboard, picks the language from VS Code's clipboard hint if available, then from auto-detection, then from the notebook default. If you paste code directly into a text line, a small prompt offers to convert it to a code block.

### Images and to-dos

- Paste an image with `Ctrl+V`. It is stored inside the database, can be resized with the mouse and is exported with the page.
- Create a checklist item with `/todo` or by typing `[] ` at the start of a line. Toggle it with a click or `Ctrl+Enter`.

## Finding things

- **Quick switcher** `Ctrl+Q`: fuzzy search for a page by title; recent pages are listed first. This shortcut never quits the app.
- **Search all notebooks** `Ctrl+Shift+F`: searches titles, text, code, callouts and handwriting, with a filter for callout kinds. Handwritten words are recognized in the background by the offline Windows ink recognizer, usually within a couple of seconds of writing. Ink stays the displayed form.
- **Find on page** `Ctrl+F`.
- **Table of contents** `Ctrl+R`: jump between the page's Heading and Sub-heading lines.
- **Page links** `Ctrl+K`: insert a link to another page. Each page lists its backlinks.
- **Command palette** `` Ctrl+` ``: every action by name.

## History and trash

- Sumi keeps versions of a page when you leave it and periodically while you edit (up to 50 per page). `Ctrl+H` opens **Version History**: navigate with the arrow keys and restore with confirmation. `Ctrl+S` adds a named checkpoint.
- Deleted pages go to the trash for 30 days. Open it with `Ctrl+Shift+Delete` to restore a page or delete it forever.

## Exporting

Press `Ctrl+Shift+E` to export a page or a notebook.

- **Markdown**: one folder per section, with SVG files for ink and sketches and images in an `assets` folder. To-dos are exported as `- [ ]` checklists. The result opens as an Obsidian vault.
- **PDF**: one page at a time. This uses the WebView2 print engine; notebook-level PDF export is not available.

## Settings and rebinding keys

Open settings with `Ctrl+,`.

- **Keyboard shortcuts**: search for a command, record a new chord and Sumi warns about conflicts. Changes apply immediately to the palette and the cheat sheet. **Reset** restores one command; **Reset all** restores every default.
- **Writing**: commit pause in milliseconds, stroke width per size level, rule spacing per notebook, and **Reset calibration**.

Fonts are set per notebook with **Notebook Settings: Fonts** (`Ctrl+Alt+,`). Page fonts are Inter, Baskerville Old Face, Poppins, Roboto, Manrope, DM Sans, IBM Plex Sans, Lora and Source Serif 4. SF Pro Display is offered only if it is installed on your PC. The code font is Cascadia Code (if installed) or JetBrains Mono.

## Backups and data location

- Notes live in a single SQLite file, `C:\LocalNotes\sumi.db` by default. If `C:\LocalNotes` cannot be written, Sumi uses its configuration folder instead.
- Change the folder from the welcome tour: open it with `Ctrl+Alt+/` and use **Change folder** on the "Where your notes live" step. The choice is remembered.
- Once a day Sumi makes an online backup in a `backups` folder next to the database and keeps the 14 most recent copies.
- To restore manually, close Sumi and copy a backup file over `sumi.db`.
- Everything stays on your PC. There are no accounts, cloud sync or network calls.

To keep a second copy, copy the folder to a drive of your choice.

## Troubleshooting

| Problem                                                       | What to try                                                                                                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ink does not appear, or a banner says the pen is not detected | The tablet driver is reporting a mouse. Check the driver's pen mode and that Windows Ink is enabled for the tablet.                                       |
| The pen does nothing when you tap the page                    | You are in Write mode. Use the mouse to point, or switch to Hand mode with `Ctrl+Shift+H`.                                                                |
| The upper pen button does not lasso                           | Map the button to right click in the driver, or to `F13`, which Sumi accepts as a held lasso key.                                                         |
| Handwriting looks uneven                                      | Re-run **Calibrate Handwriting** (`Ctrl+Alt+C`) and write at a natural size.                                                                              |
| Live ink feels laggy or a warning mentions the GPU            | In Windows Settings, System, Display, Graphics, set `Sumi` to High performance. Toggle the performance overlay with `Ctrl+Shift+F12` to see frame timing. |
| Handwriting is not found by search                            | Recognition runs in the background a few seconds after you stop writing. Try again shortly.                                                               |
| `Ctrl+Q` does not quit                                        | It opens the quick switcher by design. Close the window to quit.                                                                                          |
| SmartScreen blocks the installer                              | The installer is unsigned. Choose **More info**, then **Run anyway**.                                                                                     |
| Something looks wrong with a page                             | Open `Ctrl+H` and restore an earlier version, or restore from the daily backup.                                                                           |

Logs are written to `%APPDATA%\Sumi\logs`. When reporting a bug, attach the relevant lines.
