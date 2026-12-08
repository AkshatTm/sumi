# Sumi Architecture Overview

A concise map of how Sumi fits together. The authoritative design is [`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md); requirements are in [`PRD.md`](PRD.md) and library choices in [`TECH_STACK.md`](TECH_STACK.md).

## Processes and data flow

```mermaid
flowchart LR
  subgraph HW[Hardware]
    PEN[Pen tablet]
    KB[Keyboard and touchpad]
  end

  subgraph WV[WebView2 renderer process]
    IR[Input Router]
    STRIP[Writing strip<br/>WebGPU canvas]
    DRAW[Free-draw overlay<br/>WebGPU canvas]
    ED[Page editor<br/>Tiptap and CodeMirror]
    STORES[Zustand stores]
    WASM[ink-core<br/>WASM]
  end

  subgraph CORE[Tauri core process, Rust]
    CMD[IPC commands]
    REPO[Repository layer]
    DB[(SQLite<br/>sumi.db)]
    JOBS[Background jobs<br/>backup, versions, recognition]
    EXP[Export]
    NATIVE[ink-core<br/>native]
  end

  PEN --> IR
  KB --> IR
  IR --> STRIP
  IR --> DRAW
  IR --> ED
  STRIP --> WASM
  DRAW --> WASM
  WASM --> ED
  ED --> STORES
  STORES --> CMD
  CMD --> REPO --> DB
  JOBS --> DB
  JOBS --> NATIVE
  EXP --> DB
```

| Process              | Owns                                                                |
| -------------------- | ------------------------------------------------------------------- |
| Tauri core (Rust)    | Window, IPC commands, SQLite, background jobs, export, file system  |
| WebView2 renderer    | UI, input handling, editor, `ink-core` as WASM, WebGPU rendering    |
| WebView2 GPU process | Compositing and WebGPU, started with `--force_high_performance_gpu` |

Committing a handwritten line:

1. The pen draws live ink on a WebGPU canvas in the writing strip.
2. After a pause or `Enter`, the strokes go to `ink-core` (WASM), which smooths, finds the core zone, corrects slant, splits words and snaps them to the ruled baseline.
3. The result is inserted into the Tiptap document at the caret as inline ink word nodes, rendered as SVG paths.
4. The save queue serializes the page and sends it over IPC; the backend writes it in one SQLite transaction and queues background recognition for search.

## Module map

| Path                                        | Responsibility                                                                                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/ink-core`                           | Pure Rust ink engine: types, smoothing, gesture detection, layout, calibration, normalization, shape detection, tessellation, stroke codec, WASM bindings |
| `src-tauri/src/db`                          | SQLite connection, repository, trash, images, fonts, page metadata                                                                                        |
| `src-tauri/src/commands.rs`                 | IPC command surface                                                                                                                                       |
| `src-tauri/src/jobs.rs`                     | Backups, version checkpoints, trash purge, recognition scheduling                                                                                         |
| `src-tauri/src/recognition`                 | Offline handwriting recognition through the Windows ink recognizer                                                                                        |
| `src-tauri/src/export`                      | Markdown, SVG, HTML and PDF export                                                                                                                        |
| `src-tauri/migrations`                      | SQL schema migrations                                                                                                                                     |
| `app/src/input`                             | Input Router and pen commands                                                                                                                             |
| `app/src/strip`                             | Writing strip                                                                                                                                             |
| `app/src/draw`                              | Free-draw overlay and sketch views                                                                                                                        |
| `app/src/gpu`                               | WebGPU live ink renderer                                                                                                                                  |
| `app/src/editor`                            | Tiptap schema, block nodes, CodeMirror code boxes, language detection                                                                                     |
| `app/src/panes`, `sidebar`, `page`          | Three-pane layout, title bar, page header, page actions                                                                                                   |
| `app/src/app`                               | Command registry and default keymap                                                                                                                       |
| `app/src/palette`, `components`, `settings` | Command palette, cheat sheet, search, history, trash, export and settings screens                                                                         |
| `app/src/stores`                            | Zustand stores for mode, page, tree, ink and settings                                                                                                     |
| `app/src/ipc`                               | Typed IPC client with an in-memory fallback for tests and the browser                                                                                     |

## Key invariants

- **Pen isolation (`IN-01`).** Pointer events with `pointerType === 'pen'` only create ink, erase or lasso. They never click, focus, scroll the editor or move the caret. All pen events pass through the single capture-phase Input Router. Hand mode is the one explicit exception.
- **Pen hot path.** From pointer event to WebGPU frame there are no React state updates and no allocations. The hover dot and mode badge update imperatively.
- **Constant stroke width (`WS-07`).** Stroke width is fixed per size level, never scaled with geometry and never changed by pressure.
- **One source of truth.** All note data goes through the Rust backend into SQLite transactions. There is no `localStorage` or IndexedDB for notes.
- **Offline.** No network calls, no telemetry, no CDN assets. The content security policy allows only the app's own resources and local IPC.
- **Pure `ink-core`.** The crate has no platform or IO dependencies, so the same code builds to WASM for the renderer and natively for the backend.
- **One command registry.** Every command appears in the keymap, the palette and the hold-`Ctrl` cheat sheet. `Ctrl+Q` never quits.
- **Everything is undoable** with `Ctrl+Z`.

## Where to read more

- Input Router, stores and modules: [`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md) section 4
- `ink-core` types and the normalization pipeline: section 5
- Rendering pipeline: section 6
- Editor document model: section 7
- Persistence, IPC commands, schema and background jobs: section 9
- Performance, resilience and security: sections 11 and 12
- Testing strategy: section 13
