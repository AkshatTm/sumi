# Keyboard Shortcuts

These are the default bindings. Every command can be rebound in Settings (`Ctrl+,`), and the live bindings are shown in the command palette (`` Ctrl+` ``) and in the cheat sheet that appears when you hold `Ctrl` for one second.

Source of truth: `app/src/app/keymap.default.json` and the command registry in `app/src/app/commands.ts`.

## Navigation

| Shortcut         | Command              |
| ---------------- | -------------------- |
| `Ctrl+N`         | New Page             |
| `Alt+Left`       | Back                 |
| `Alt+Right`      | Forward              |
| `Ctrl+Tab`       | Next Page            |
| `Ctrl+Shift+Tab` | Previous Page        |
| `` Ctrl+` ``     | Command Palette      |
| `Ctrl+Q`         | Quick Switcher       |
| `Ctrl+F`         | Find on Page         |
| `Ctrl+Shift+F`   | Search All Notebooks |
| `Ctrl+R`         | Table of Contents    |
| `Ctrl+K`         | Insert Page Link     |
| `Ctrl+Alt+/`     | Show Welcome Tour    |
| `Ctrl+,`         | Settings             |

`Ctrl+Q` opens the quick switcher and never quits the app.

## View

| Shortcut         | Command                    |
| ---------------- | -------------------------- |
| `Ctrl+Shift+S`   | Toggle Sidebar             |
| `Ctrl+Shift+D`   | Toggle Page List           |
| `F11`            | Toggle Full Page View      |
| `Ctrl+=`         | Zoom In                    |
| `Ctrl+-`         | Zoom Out                   |
| `Ctrl+0`         | Reset Zoom                 |
| `Ctrl+Alt+0`     | Zoom 100%                  |
| `Ctrl+Alt+9`     | Zoom to Page Width         |
| `Ctrl+Shift+F12` | Toggle Performance Overlay |

## Edit

| Shortcut       | Command |
| -------------- | ------- |
| `Ctrl+Z`       | Undo    |
| `Ctrl+Shift+Z` | Redo    |

## Size levels

| Shortcut | Command                 |
| -------- | ----------------------- |
| `Ctrl+1` | Size Level: Small       |
| `Ctrl+2` | Size Level: Body        |
| `Ctrl+3` | Size Level: Sub-heading |
| `Ctrl+4` | Size Level: Heading     |
| `Ctrl+]` | Size Level Up           |
| `Ctrl+[` | Size Level Down         |

## Ink

| Shortcut         | Command                 |
| ---------------- | ----------------------- |
| `Alt+1`          | Pen                     |
| `Alt+2`          | Red pen                 |
| `Alt+3`          | Highlighter             |
| `Ctrl+J`         | Join Selected Ink Words |
| `Ctrl+Backspace` | Delete Last Word        |
| `Escape`         | Clear Writing Strip     |
| `Ctrl+Alt+C`     | Calibrate Handwriting   |

## Blocks

| Shortcut           | Command                    |
| ------------------ | -------------------------- |
| `Ctrl+Shift+C`     | Paste Code Block           |
| `Ctrl+Shift+A` `K` | Insert Callout: Key idea   |
| `Ctrl+Shift+A` `C` | Insert Callout: Complexity |
| `Ctrl+Shift+A` `E` | Insert Callout: Edge case  |
| `Ctrl+Shift+A` `M` | Insert Callout: Mistake    |
| `Ctrl+Shift+A` `N` | Insert Callout: Note       |
| `Ctrl+G`           | Insert Toggle Block        |
| `Ctrl+D`           | Insert Divider             |
| `Ctrl+Enter`       | Toggle To-do               |
| `Alt+Up`           | Move Block Up              |
| `Alt+Down`         | Move Block Down            |
| `Ctrl+Shift+X`     | Delete Current Block       |

Callout chords are two steps: press `Ctrl+Shift+A`, release, then press the letter.

## Page

| Shortcut            | Command                  |
| ------------------- | ------------------------ |
| `Ctrl+Alt+W`        | Rule Style: Wide         |
| `Ctrl+Alt+L`        | Rule Style: College      |
| `Ctrl+Alt+G`        | Rule Style: Grid         |
| `Ctrl+Alt+N`        | Rule Style: None         |
| `Ctrl+Shift+N`      | New Page from Template   |
| `Ctrl+Alt+D`        | Duplicate Page           |
| `Ctrl+Alt+M`        | Move Page to Section     |
| `Ctrl+Alt+S`        | Star or Unstar Page      |
| `Ctrl+Alt+F`        | Show Starred Pages Only  |
| `Ctrl+S`            | Create Checkpoint        |
| `Ctrl+H`            | Version History          |
| `Ctrl+Alt+,`        | Notebook Settings: Fonts |
| `Ctrl+Shift+Delete` | Open Trash               |
| `Ctrl+Shift+E`      | Export Page or Notebook  |

## Modes

| Shortcut       | Command               |
| -------------- | --------------------- |
| `Ctrl+T`       | Toggle Free-draw Mode |
| `Ctrl+E`       | Toggle Eraser Mode    |
| `Ctrl+Shift+H` | Toggle Hand Mode      |

## Pen and tablet

These are not in the keymap because they depend on the pen and the tablet driver.

| Input                          | Action                                                      |
| ------------------------------ | ----------------------------------------------------------- |
| Hold `Alt` while using the pen | Erase whole strokes the pen touches                         |
| Hold the upper pen button      | Lasso select (or hold `F13` if the driver sends it)         |
| Lower pen button               | Scroll the page and pan inside sketches (driver Pan/Scroll) |
| `Shift` at the end of a stroke | Disable shape assist for that stroke in free-draw mode      |
| Tablet key 1                   | Size up (`Ctrl+]`)                                          |
| Tablet key 2                   | Size down (`Ctrl+[`)                                        |
| Tablet key 3                   | Toggle free-draw (`Ctrl+T`)                                 |
| Tablet key 4                   | Full page view (`F11`)                                      |
| Hold `Ctrl` for one second     | Show the cheat sheet                                        |

The tablet keys are the suggested driver mapping for the HUION HS64.
