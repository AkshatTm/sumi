# Sumi — Agent Skills Setup

Skills are installed **per workspace** in `.agents/skills/` so they travel with the repo. Antigravity uses the same `SKILL.md` format as Claude Code, so one set of skills serves both.

Install everything **before** pasting the master prompt. Run the commands from the repo root in PowerShell.

---

## 1. The skill set

| #   | Skill                                           | Source                                                            | Used for                                                                                                                       | Phases         |
| --- | ----------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| 1   | **Superpowers**                                 | `obra/superpowers`                                                | Test-driven development, systematic debugging, writing plans, verification before claiming "done", subagent-driven development | All            |
| 2   | **Ponytail**                                    | `DietrichGebert/ponytail`                                         | Stops over-building: smallest correct solution, no needless wrappers or libraries                                              | All            |
| 3   | **Tauri v2**                                    | `pedronauck/skills` → `tauri-v2`                                  | Tauri 2 capabilities, IPC commands, config, plugins, avoiding common Tauri 2 errors                                            | P0, P1, P5, P6 |
| 4   | **Rust skills**                                 | `leonardomso/rust-skills`                                         | Idiomatic Rust, ownership, error handling, performance, clippy-clean code                                                      | P0, P1, P3, P5 |
| 5   | **WebGPU**                                      | `cazala/webgpu-skill` → `webgpu`                                  | Raw WebGPU device setup, pipelines, buffers, device-loss handling                                                              | P0, P3, P4     |
| 6   | **Tiptap** (official)                           | `ueberdosis/tiptap`                                               | Tiptap 3 custom nodes, node views, commands, React integration                                                                 | P2, P3, P4     |
| 7   | **React best practices**                        | `vercel-labs/agent-skills` → `vercel-react-best-practices`        | Re-render control, memoization, bundle size                                                                                    | P2–P6          |
| 8   | **Impeccable**                                  | `pbakaus/impeccable`                                              | Primary design skill: typography, colour, spacing, UX writing, design audits                                                   | P1, P2, P6     |
| 9   | **Taste**                                       | `Leonxlnx/taste-skill` → `design-taste-frontend`                  | Second design opinion; anti-generic UI                                                                                         | P6 polish only |
| 10  | **Web design guidelines**                       | `vercel-labs/agent-skills` → `web-design-guidelines`              | Accessibility and UX audit at the end of each UI phase                                                                         | P2, P4, P6     |
| 11  | **Chrome DevTools** (Google first-party plugin) | Antigravity Settings → Customizations → Build with Google Plugins | Inspecting the Vite dev build in a browser: console, performance, layout                                                       | All UI phases  |

### Precedence when skills disagree

1. `docs/PRD.md`, `docs/SYSTEM_DESIGN.md`, `docs/TECH_STACK.md`, `docs/DESIGN.md` always win.
2. Superpowers sets the workflow (test first, verify before done).
3. Ponytail decides _how much_ code; it never removes a PRD requirement.
4. Impeccable is the design authority; Taste only suggests polish and must stay inside `docs/DESIGN.md`. Both skills target marketing sites by default: Sumi is a dense, quiet productivity tool, so no hero sections, gradients or motion-heavy effects.
5. The Superpowers **brainstorming** skill is skipped: the spec is final. Questions go to `PROGRESS.md` → Decisions instead.

---

## 2. Install commands

**—— START COPY ——**

```powershell
npx agy-superpowers@latest init
npx skills add DietrichGebert/ponytail --agent antigravity -y
npx skills add pedronauck/skills --skill tauri-v2 --agent antigravity -y
npx skills add leonardomso/rust-skills --agent antigravity -y
npx skills add cazala/webgpu-skill --skill webgpu --agent antigravity -y
npx skills add ueberdosis/tiptap --agent antigravity -y
npx skills add vercel-labs/agent-skills --skill vercel-react-best-practices --agent antigravity -y
npx skills add vercel-labs/agent-skills --skill web-design-guidelines --agent antigravity -y
npx skills add pbakaus/impeccable --agent antigravity -y
npx skills add Leonxlnx/taste-skill --skill design-taste-frontend --agent antigravity -y
```

**—— STOP COPY ——**

Notes:

- If a command rejects `--agent antigravity`, run it without that flag and pick **Antigravity** when the CLI asks which agent to install for.
- Superpowers alternative (Antigravity CLI): `agy plugin install https://github.com/obra/superpowers`. Use one method, not both.
- Ponytail: after install, set it to **lite** mode (`/ponytail lite`). Lite follows the requested design and only _suggests_ cheaper options; this keeps it from cutting PRD features.
- Chrome DevTools: install it from the Antigravity UI (Settings → Customizations → Build with Google Plugins).
- Read each `SKILL.md` once after install. Skills are instructions the agent follows; check nothing in them conflicts with `AGENTS.md`.

---

## 3. Verify

```powershell
Get-ChildItem .agents\skills -Directory | Select-Object Name
```

Expected: one folder per skill above (Superpowers adds several), plus `.agents/rules/` from Superpowers.

Then copy the project rules into place:

```powershell
New-Item -ItemType Directory -Force .agents\rules | Out-Null
Copy-Item AGENTS.md .agents\rules\sumi.md
Copy-Item AGENTS.md CLAUDE.md
```
