# Sumi — Tech Stack

Companion to `PRD.md` and `SYSTEM_DESIGN.md`. This document fixes **which tools and libraries are used, and why**. Use the latest stable release of each item unless a major version is pinned here. Do not add a dependency that is not listed without recording it in the "Added dependencies" table at the end, with a reason.

---

## 1. Stack at a glance

| Layer             | Choice                                | Pinned major | Why                                                                                     |
| ----------------- | ------------------------------------- | ------------ | --------------------------------------------------------------------------------------- |
| Desktop shell     | Tauri                                 | 2.x          | Rust backend, small binary, native window, uses the WebView2 that ships with Windows 11 |
| Rendering engine  | WebView2 (Chromium)                   | system       | GPU compositing, WebGPU, pointer events with pressure and hover                         |
| Backend language  | Rust                                  | stable       | Speed and safety for the database, jobs, recognition                                    |
| Ink engine        | `ink-core` Rust crate → WASM + native | —            | Normalization in the renderer with no IPC; shared with the backend                      |
| Database          | SQLite via `rusqlite` (bundled)       | latest       | Crash-safe, FTS5, single file                                                           |
| Frontend language | TypeScript (strict)                   | 5.x          | Type safety across IPC and the editor                                                   |
| UI framework      | React                                 | 19.x         | Best-known by agents; large ecosystem                                                   |
| Build tool        | Vite                                  | latest       | Fast dev server; the Tauri template default                                             |
| Styling           | Tailwind CSS                          | 4.x          | Fast, consistent dark theme with design tokens                                          |
| State             | Zustand                               | 5.x          | Small, works outside React (needed for imperative ink code)                             |
| Page editor       | Tiptap (ProseMirror)                  | 3.x          | Custom inline/block nodes, history, keymaps                                             |
| Code editor       | CodeMirror                            | 6.x          | Fast, embeddable, language packages                                                     |
| Live ink          | WebGPU (raw API)                      | —            | Lowest-latency drawing; one draw call per frame                                         |
| Committed ink     | Inline SVG paths                      | —            | Crisp at any zoom; GPU-rasterized by Chromium                                           |
| Package manager   | pnpm                                  | latest       | Fast, strict, workspace support                                                         |

---

## 2. Prerequisites (Windows 11)

| Tool                                                       | Install                                          | Check                                |
| ---------------------------------------------------------- | ------------------------------------------------ | ------------------------------------ |
| Microsoft C++ Build Tools ("Desktop development with C++") | Visual Studio Installer                          | `cl` available in a Developer prompt |
| WebView2 Runtime                                           | Preinstalled on Windows 11                       | —                                    |
| Rust (stable, MSVC toolchain)                              | `rustup`                                         | `rustc --version`                    |
| WASM target                                                | `rustup target add wasm32-unknown-unknown`       | —                                    |
| wasm-pack                                                  | `cargo install wasm-pack`                        | `wasm-pack --version`                |
| Node.js LTS                                                | nodejs.org or `winget install OpenJS.NodeJS.LTS` | `node -v`                            |
| pnpm                                                       | `npm install -g pnpm`                            | `pnpm -v`                            |
| Tauri CLI                                                  | project dev dependency `@tauri-apps/cli`         | `pnpm tauri --version`               |
| tauri-driver (E2E)                                         | `cargo install tauri-driver`                     | —                                    |
| Microsoft Edge WebDriver (E2E)                             | Version matching the installed WebView2          | —                                    |

GPU: in **Windows Settings → System → Display → Graphics**, set both the dev executable (`src-tauri\target\debug\sumi.exe`) and the release build to **High performance** (NVIDIA).

---

## 3. Rust crates

### 3.1 `crates/ink-core`

Must stay pure Rust with no platform or IO dependencies, so it compiles to both `wasm32-unknown-unknown` and native.

| Crate                             | Purpose                                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `lyon_tessellation` + `lyon_path` | Stroke tessellation (round caps/joins) and outline paths                                        |
| `miniz_oxide`                     | DEFLATE compression for stroke blobs and snapshots; pure Rust, so it works in WASM and natively |
| `serde` + `serde_json`            | Fixture loading and calibration (de)serialization                                               |
| `wasm-bindgen` (feature `wasm`)   | WASM exports                                                                                    |
| `js-sys` (feature `wasm`)         | Typed array interop                                                                             |
| `proptest` (dev)                  | Property tests                                                                                  |
| `criterion` (dev)                 | Benchmarks                                                                                      |
| `rand` + `rand_chacha` (dev)      | Seeded randomness for the synthetic fixture generator                                           |

### 3.2 `src-tauri`

| Crate                                                 | Purpose                                       |
| ----------------------------------------------------- | --------------------------------------------- |
| `tauri` 2.x                                           | App shell, IPC                                |
| `tauri-plugin-dialog`                                 | Notes-folder picker                           |
| `tauri-plugin-window-state`                           | Remember window size/position                 |
| `tauri-plugin-single-instance`                        | Prevent two instances writing to one database |
| `rusqlite` (features `bundled`, `backup`)             | SQLite with FTS5 and the online backup API    |
| `rusqlite_migration`                                  | Schema migrations via `user_version`          |
| `serde`, `serde_json`                                 | IPC payloads                                  |
| `thiserror`                                           | Typed errors returned to the frontend         |
| `anyhow`                                              | Internal error plumbing in jobs               |
| `tokio` (via Tauri's runtime)                         | Background jobs                               |
| `ulid`                                                | Ids                                           |
| `windows` (features for `UI_Input_Inking`)            | Ink recognition (Phase 5)                     |
| `tracing` + `tracing-subscriber` + `tracing-appender` | Logs to `%APPDATA%\Sumi\logs`                 |
| `ink-core` (path dependency)                          | Shared ink logic                              |

---

## 4. Frontend packages

| Package                                                                                                     | Purpose                                                                             |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `react`, `react-dom`                                                                                        | UI                                                                                  |
| `@tauri-apps/api`                                                                                           | `invoke`, events, window                                                            |
| `@tauri-apps/plugin-dialog`                                                                                 | Folder picker                                                                       |
| `zustand`                                                                                                   | Stores                                                                              |
| `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`                                                        | Editor core (headings disabled; levels are a paragraph attribute)                   |
| `@tiptap/extension-details` (or a custom toggle node)                                                       | Toggle block                                                                        |
| `@tiptap/extension-unique-id` (or a custom id plugin)                                                       | Stable block ids                                                                    |
| `codemirror`, `@codemirror/view`, `@codemirror/state`                                                       | Code blocks                                                                         |
| `@codemirror/lang-cpp`, `-rust`, `-python`, `-java`, `-javascript`, `-sql`, `@codemirror/legacy-modes` (Go) | Language support                                                                    |
| `@codemirror/language`                                                                                      | Highlighting, bracket matching                                                      |
| `highlight.js` (`core` + selected languages only)                                                           | Language auto-detection on paste                                                    |
| `fractional-indexing`                                                                                       | Sort keys                                                                           |
| `ulid`                                                                                                      | Client-side ids                                                                     |
| `cmdk`                                                                                                      | Command palette and quick switcher UI                                               |
| `@tanstack/react-virtual`                                                                                   | Sidebar virtualization                                                              |
| Fonts: none installed                                                                                       | Segoe UI Variable (system) for UI, Cascadia Code (system) for code; no font loading |
| `tailwindcss`, `@tailwindcss/vite`                                                                          | Styling                                                                             |
| `@webgpu/types` (dev)                                                                                       | WebGPU typings                                                                      |
| `vitest`, `@testing-library/react`, `jsdom` (dev)                                                           | Unit tests                                                                          |
| `@wdio/cli`, `@wdio/local-runner`, `@wdio/mocha-framework` (dev)                                            | E2E with `tauri-driver`                                                             |
| `typescript`, `@biomejs/biome` (dev)                                                                        | Types; lint + format in one tool                                                    |

The `ink-core` WASM package is built by `wasm-pack build crates/ink-core --target web --features wasm` and imported as a workspace package `@sumi/ink-core`.

---

## 5. Configuration that matters

### 5.1 `tauri.conf.json` (relevant parts)

```json
{
  "productName": "Sumi",
  "identifier": "dev.akshat.sumi",
  "app": {
    "windows": [
      {
        "title": "Sumi",
        "width": 1400,
        "height": 900,
        "minWidth": 1000,
        "minHeight": 700,
        "decorations": true,
        "additionalBrowserArgs": "--force_high_performance_gpu --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection"
      }
    ],
    "security": {
      "csp": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ipc: http://ipc.localhost"
    }
  }
}
```

Setting `additionalBrowserArgs` replaces Tauri's default WebView2 arguments, which is why the default `--disable-features=…` list is repeated. Check the current Tauri default before changing it.

### 5.2 `capabilities/default.json`

Allow only: `core:default`, `dialog:allow-open`, `window-state:default`, plus the app's own commands. No `shell`, no `http`, no broad `fs` scopes.

### 5.3 Rust release profile

```toml
[profile.release]
opt-level = 3
lto = "fat"
codegen-units = 1
panic = "abort"
strip = true

[profile.release.package.ink-core]
opt-level = 3
```

For the WASM build, use `wasm-opt -O3` (run by `wasm-pack` in release mode).

### 5.4 TypeScript

`"strict": true`, `"noUncheckedIndexedAccess": true`, `"exactOptionalPropertyTypes": true`.

---

## 6. Scripts

| Script       | Command                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `pnpm dev`   | Builds ink-core WASM (dev), then `tauri dev`                                                         |
| `pnpm build` | WASM release build, then `tauri build`                                                               |
| `pnpm wasm`  | `wasm-pack build crates/ink-core --target web --features wasm --out-dir ../../app/src/wasm/ink-core` |
| `pnpm test`  | `cargo test --workspace` + `vitest run`                                                              |
| `pnpm bench` | `cargo bench -p ink-core`                                                                            |
| `pnpm e2e`   | `tauri build --debug` then `wdio run e2e/wdio.conf.ts`                                               |
| `pnpm lint`  | `biome check .` + `cargo clippy --workspace -- -D warnings` + `cargo fmt --check`                    |

---

## 7. Rejected alternatives

| Option                                  | Why not                                                                                                                           |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Pure-Rust GUI (egui, iced, Slint, GPUI) | No mature rich-text block editor or embeddable code editor; would mean building three editors                                     |
| Electron                                | Bundles its own Chromium (large); Tauri gives the same Chromium engine through WebView2 with a Rust backend                       |
| Excalidraw / tldraw                     | Paint-style tooling the user explicitly does not want; tldraw's license adds friction. Free-draw mode + shape assist replace them |
| JSON files per page as storage          | Rewriting large files on every commit; no transactions; search needs a separate index anyway                                      |
| IndexedDB / localStorage                | Lives inside the WebView profile; harder to back up; not crash-safe enough                                                        |
| Local LLM (Ollama)                      | Too heavy for the laptop; AI is parked and will use a cloud API on demand                                                         |
| `perfect-freehand`                      | Pressure-varying width conflicts with the constant-width rule; tessellation is done in Rust instead                               |
| Canvas 2D for live ink                  | Kept only as a fallback if WebGPU is unavailable (`desynchronized: true` context)                                                 |

---

## 8. Hardware assumptions

| Item        | Value                                                      |
| ----------- | ---------------------------------------------------------- |
| OS          | Windows 11                                                 |
| GPU         | NVIDIA, 4 GB VRAM (discrete) + integrated GPU              |
| Tablet      | HUION HS64, pen mode (absolute), Windows Ink on            |
| Tablet keys | `Ctrl+]`, `Ctrl+[`, `Ctrl+T`, `F11`                        |
| Pen buttons | Lower = Pan/Scroll; upper = barrel button (fallback `F13`) |

---

## 9. Agent tooling

Sumi is built by AI agents (Antigravity in Orchestrator mode, with Claude Code as a reviewer). Skills, install commands and their precedence are in `SKILLS_SETUP.md`; always-on rules are in `AGENTS.md`.

| Skill                                    | Area                                          |
| ---------------------------------------- | --------------------------------------------- |
| Superpowers                              | Process: TDD, debugging, plans, verification  |
| Ponytail (lite)                          | Scope control                                 |
| Tauri v2                                 | Shell, IPC, capabilities                      |
| Rust skills                              | Rust code quality                             |
| WebGPU                                   | Live ink rendering                            |
| Tiptap (official)                        | Editor nodes and commands                     |
| Vercel React best practices              | React performance                             |
| Impeccable, Taste, Web design guidelines | UI design and audits, inside `docs/DESIGN.md` |
| Chrome DevTools (Google plugin)          | Inspecting the dev build                      |

Test assets: Hershey Simplex font data (public domain), vendored at `crates/ink-core/fixtures/fonts/hershey-simplex.jhf`, used only by the synthetic fixture generator.

---

## 10. Added dependencies

Record every dependency added beyond this document.

| Package / crate                                                                                                                         | Version | Reason                                                                                                                                                                                                                     | Phase |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `thiserror` (in `crates/ink-core`)                                                                                                      | `2.x`   | Typed errors for pure-Rust `ink-core` functions (already listed for `src-tauri` in §3.2)                                                                                                                                   | P0    |
| `@codemirror/commands`                                                                                                                  | `6.x`   | `indentWithTab` and `defaultKeymap` for CodeMirror 6 code blocks (`BL-02`)                                                                                                                                                 | P2    |
| `webview2-com` (src-tauri, Windows)                                                                                                     | `0.39`  | `PrintToPdf` on a hidden WebView2 window for PDF export (`DB-07`); same version Tauri already locks, no new download                                                                                                       | P6    |
| `windows-core` (src-tauri, Windows)                                                                                                     | `0.62`  | `Interface`/`HSTRING` types matching `webview2-com` 0.39 for the `PrintToPdf` call (`DB-07`); already in `Cargo.lock`                                                                                                      | P6    |
| `@fontsource-variable/inter`                                                                                                            | `5.x`   | Bundled UI font, no CDN (`TY-01`)                                                                                                                                                                                          | P7    |
| `@fontsource/poppins`, `roboto`, `manrope`, `dm-sans`, `ibm-plex-sans`, `lora`, `source-serif-4`, `libre-baskerville`, `jetbrains-mono` | `5.x`   | Bundled per-notebook page fonts and code font (`TY-02`); Baskerville Old Face and Cascadia Code use installed system fonts via `local()`; SF Pro Display is never bundled (Apple licence) and is offered only if installed | P7    |
| `@uiw/codemirror-theme-vscode`                                                                                                          | `4.x`   | VS Code Dark+ colours for CodeMirror 6 code boxes (`CB-03`)                                                                                                                                                                | P7    |
| `window-vibrancy` (src-tauri)                                                                                                           | `0.6`   | Windows 11 Mica backdrop for the custom title bar window (`UX-02`), solid fallback elsewhere                                                                                                                               | P7    |
| `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex`, `@astryxdesign/cli` (dev)                                      | `0.7.x` | Meta Astryx UI primitives, `<Theme>` provider, `defineTheme`, and semantic design tokens for Sumi Atelier UI                                                                                                               | P8    |
| `@lezer/highlight`                                                                                                                      | `1.x`   | Direct Lezer syntax tag mapping for `#include` / preprocessor directive highlighting in CodeMirror 6 (`CB-03`)                                                                                                             | P8    |
