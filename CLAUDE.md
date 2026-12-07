# Sumi — Agent Rules

Always-on rules for every agent working in this repo (Antigravity, Claude Code, subagents). Copies live at `.agents/rules/sumi.md` and `CLAUDE.md`; this file is the source of truth.

## Source of truth

1. `docs/PRD.md`: what to build (requirement IDs such as `WS-06`).
2. `docs/SYSTEM_DESIGN.md`: how to build it.
3. `docs/TECH_STACK.md`: which tools and libraries.
4. `docs/DESIGN.md`: how it looks.
5. `PROGRESS.md`: current state, decisions, blockers. Read it at the start of every session and every phase.

If two documents conflict, the order above decides. Record the conflict and your resolution in `PROGRESS.md` → Decisions.

## Product rules that must never break

- A pen event (`pointerType === 'pen'`) only creates ink, erases or lassos. It never clicks, focuses, scrolls the editor or moves the caret. All pen events go through the Input Router.
- Mouse, touchpad and keyboard do all pointing, selecting and commands.
- Ink stroke width is fixed per size level and is never scaled with geometry.
- Pressure never changes stroke width.
- Every user action is undoable with `Ctrl+Z`.
- All note data is stored through the Rust backend in SQLite transactions. Never use localStorage or IndexedDB for note data.
- The app works fully offline. No network calls, no telemetry, no CDN assets.
- `ink-core` stays pure Rust with no platform or IO dependencies, so it compiles to WASM and natively.
- Every command is in the command registry, so it appears in the keymap, the palette and the hold-`Ctrl` cheat sheet.
- `Ctrl+Q` never quits the app.

## Code rules

- Write no comments in code. Use clear names and small functions instead. Doc files may explain things; source files may not contain comments.
- TypeScript strict mode. No `any`. No `@ts-ignore`.
- Rust: `cargo clippy -- -D warnings` and `cargo fmt` clean. No `unwrap()` or `expect()` outside tests; return typed errors.
- No new dependency unless it is in `docs/TECH_STACK.md`, or you add it to that file's "Added dependencies" table with a reason.
- Smallest correct solution. Do not build features, abstractions or options the PRD does not ask for.
- Keep the pen hot path (pointer events → WebGPU frame) free of React state updates and allocations.

## Workflow rules

- Work phase by phase (P0 → P6). Do not start a phase until the previous phase's automated checks pass, apart from items logged in Blockers.
- Test first for `ink-core`, the backend and the Input Router (Superpowers TDD skill).
- Before marking anything done, run: `pnpm lint`, `pnpm test`, and for UI changes start the app and check it (Superpowers verification skill). Paste the command output summary into `PROGRESS.md`.
- Commit after every passing step with a message `P<n>: <what>` (for example `P3: word split with calibrated gap`). Never commit failing tests.
- One branch per phase (`phase/p3-ink-engine`); merge to `main` when the phase's automated checks pass.
- Checks that need the real HS64 pen or a human eye go to `PROGRESS.md` → Human checks, marked `PENDING`. Do not stop for them; continue with the next work.
- Do not ask the user questions during the run. Decide using the docs, log the decision in `PROGRESS.md` → Decisions, and continue.
- If blocked on one item for more than 3 attempts, log it in `PROGRESS.md` → Blockers with what you tried, then move to the next item.
- Never delete or rewrite `docs/` requirements to make a check pass. Propose changes in `PROGRESS.md` → Decisions instead.

## Skills

Use the installed skills (see `SKILLS_SETUP.md`): Superpowers for process; Ponytail (lite) for scope; Tauri v2, Rust, WebGPU, Tiptap and React best practices for implementation; Impeccable for UI design, with Taste only for polish and Web design guidelines for audits. Skip the Superpowers brainstorming skill: the spec is final.

## Definition of done (any task)

1. The requirement IDs it covers are listed in the commit and in `PROGRESS.md`.
2. Tests for it exist and pass.
3. Lint and type checks pass.
4. It runs in the app (UI) or in tests (non-UI).
5. `PROGRESS.md` is updated.
