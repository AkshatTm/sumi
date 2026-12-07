# Sumi (墨)

A local-first Windows desktop notebook for handwritten coding notes (DSA, Rust, and system design), built for a screenless pen tablet (HUION HS64) + keyboard/touchpad workflow.

## Phase Status

| Phase | Scope                        | Status                  | Tag       |
| ----- | ---------------------------- | ----------------------- | --------- |
| P0    | Pen and GPU spike            | Automated checks passed | `p0-done` |
| P1    | Database and shell           | Not started             | —         |
| P2    | Typed editor                 | Not started             | —         |
| P3    | Ink engine and writing strip | Not started             | —         |
| P4    | Free-draw mode               | Not started             | —         |
| P5    | Find everything              | Not started             | —         |
| P6    | Polish and export            | Not started             | —         |

## What Sumi Is

Every handwritten line written in the writing strip is automatically normalized onto ruled register lines at four fixed size levels with constant, unscaled stroke width. The right hand only writes or draws with the pen (`IN-01`: pen events never click UI, focus controls, or move the caret); the left hand handles navigation, blocks, code pasting, and commands via keyboard and touchpad.

### Core Rules

- **Strict pen isolation (`IN-01`)**: `pointerType === 'pen'` only inks, erases, or lassos.
- **Constant stroke width (`WS-07`)**: stroke thickness is fixed per size level and never scaled with geometry or pen pressure.
- **100% offline & local-first**: single SQLite file (`C:\LocalNotes\sumi.db`) with transactional commits, WAL mode, daily backups, and zero network calls.
- **Tauri 2 + Rust (`ink-core` WASM & native) + React 19 + Tiptap 3 + CodeMirror 6 + raw WebGPU**.

## Workspace Preview

> Screenshot placeholder — will be captured once P1/P2 shell and editor UI land (`docs/DESIGN.md` dark register).

## Prerequisites (Windows 11)

See [`docs/TECH_STACK.md`](docs/TECH_STACK.md) §2 for full details:

- Microsoft C++ Build Tools ("Desktop development with C++")
- Rust stable (`x86_64-pc-windows-msvc`) + `wasm32-unknown-unknown` target + `clippy` + `rustfmt`
- `wasm-pack`
- Node.js LTS + `pnpm`
- WebView2 Runtime (preinstalled on Windows 11)

## Commands

```powershell
pnpm install
pnpm wasm
pnpm dev
pnpm lint
pnpm test
pnpm bench
pnpm build
```

## Documentation

- [Product Requirements (`docs/PRD.md`)](docs/PRD.md)
- [System Design (`docs/SYSTEM_DESIGN.md`)](docs/SYSTEM_DESIGN.md)
- [Tech Stack (`docs/TECH_STACK.md`)](docs/TECH_STACK.md)
- [Visual Design (`docs/DESIGN.md`)](docs/DESIGN.md)
- [Agent Rules (`AGENTS.md`)](AGENTS.md)
- [Progress & Human Checks (`PROGRESS.md`)](PROGRESS.md)
