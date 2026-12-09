# Contributing to Sumi

Thank you for your interest. This document explains how to set up the project and what a good change looks like.

## Setup

Install the prerequisites listed in [`docs/TECH_STACK.md`](docs/TECH_STACK.md) section 2 (C++ Build Tools, Rust stable with the `wasm32-unknown-unknown` target, `wasm-pack`, Node.js LTS, `pnpm`, WebView2), then:

```powershell
pnpm install
pnpm wasm
pnpm dev
```

Useful commands:

| Command      | Purpose                                                      |
| ------------ | ------------------------------------------------------------ |
| `pnpm wasm`  | Build `ink-core` to WebAssembly (dev profile)                |
| `pnpm dev`   | Run the app with hot reload                                  |
| `pnpm test`  | Rust workspace tests and the Vitest suites                   |
| `pnpm lint`  | Biome, `cargo clippy -- -D warnings` and `cargo fmt --check` |
| `pnpm bench` | `ink-core` benchmarks                                        |
| `pnpm build` | Release build and installer                                  |

On PowerShell 5.1, chain commands with `;` rather than `&&`.

If you move or rename the repository folder, run `cargo clean -p ink-core -p sumi` once. Cached test binaries keep the old path and the fixture tests will fail until they are rebuilt.

## Read first

1. [`docs/PRD.md`](docs/PRD.md): what to build, with requirement IDs such as `WS-06`.
2. [`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md): how it is built.
3. [`docs/TECH_STACK.md`](docs/TECH_STACK.md): which libraries are allowed.
4. [`docs/DESIGN.md`](docs/DESIGN.md): how it looks.
5. [`PROGRESS.md`](PROGRESS.md): current state and decisions.

If documents conflict, the order above decides.

## Branches and commits

- Branch from `main`. Use one branch per piece of work, for example `phase/p8-something` or `fix/save-queue-race`.
- Commit messages follow `P<n>: <what>`, where `n` is the phase the work belongs to, for example `P3: word split with calibrated gap`. Mention requirement IDs in the body or in brackets when the change covers them.
- Never commit a failing test.

## Code rules

- **No comments in source files.** Use clear names and small functions. Explanations belong in `docs/`.
- TypeScript is strict. No `any`, no `@ts-ignore`.
- Rust must pass `cargo clippy -- -D warnings` and `cargo fmt`. No `unwrap()` or `expect()` outside tests; return typed errors.
- Write tests first for `ink-core`, the backend and the Input Router.
- Keep `ink-core` pure: no platform or IO dependencies, so it builds to WASM and natively.
- Keep the pen hot path (pointer events to WebGPU frame) free of React state updates and allocations.
- Add a dependency only if it is in `docs/TECH_STACK.md`, or add it to that file's "Added dependencies" table with a reason.
- Every command goes in the command registry so it appears in the keymap, the palette and the cheat sheet.
- Note data goes through the Rust backend into SQLite. Never use `localStorage` or IndexedDB for notes.
- No network calls, telemetry or CDN assets.

### Product rules that must not break

- A pen event (`pointerType === 'pen'`) only creates ink, erases or lassos. It never clicks, focuses, scrolls the editor or moves the caret, and all pen events go through the Input Router.
- Ink stroke width is fixed per size level. Pressure never changes it.
- Every user action is undoable with `Ctrl+Z`.
- `Ctrl+Q` never quits the app.

## Before you commit

Format everything, including Markdown, then run the checks:

```powershell
pnpm exec biome check --write .
pnpm lint
pnpm test
```

For UI changes, also start the app (`pnpm dev`) and check the change by hand. Work that needs the real pen goes in `PROGRESS.md` under Human checks as `PENDING`.

## Pull request checklist

- [ ] The change is the smallest correct solution and adds no feature the PRD does not ask for.
- [ ] Requirement IDs it covers are listed in the commit and in the PR.
- [ ] Tests exist and pass (`pnpm test`).
- [ ] `pnpm lint` passes and `pnpm exec biome check --write .` has been run.
- [ ] No comments were added to source files and no `any`, `unwrap()` or `expect()` outside tests.
- [ ] No new dependency, or it is recorded in `docs/TECH_STACK.md`.
- [ ] UI changes were checked in the running app.
- [ ] `PROGRESS.md` is updated, and docs under `docs/` are not rewritten to make a check pass.

## Reporting bugs and ideas

Use the issue templates in `.github/ISSUE_TEMPLATE/`. For security issues, follow [`SECURITY.md`](SECURITY.md) instead of opening a public issue.
