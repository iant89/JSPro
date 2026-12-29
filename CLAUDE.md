# CLAUDE.md — JSPro

Instructions for Claude Code working in this repository. `PROMPT.md` is the source of truth for product requirements; this file is the operating manual. If the two conflict, `PROMPT.md` wins and this file should be corrected.

## What JSPro is

A mobile-first, browser-only JavaScript/TypeScript IDE (inspired by RunJS), deployed as a static site to GitHub Pages. No backend, no SSR, no server-side execution, no database server.

## Stack

- React + TypeScript (strict) + Vite
- CodeMirror 6 (`@codemirror/*` core packages + `lang-javascript`, `lang-html`, `lang-css`, `lang-json`)
- TypeScript Compiler API (`typescript`, pinned to 6.0.x: 7.x is the native compiler with no in-browser API) — **only inside the Compiler worker**, never on the main thread
- Web Workers (`type: "module"`), sandboxed `<iframe>` for preview
- IndexedDB (primary persistence); `localStorage` only for tiny noncritical prefs
- JSZip for ZIP export; Lucide React for icons; CSS Modules for styling
- Vitest + React Testing Library + `fake-indexeddb`; Playwright (Desktop Chromium, iPhone/WebKit, Pixel/Chromium)
- GitHub Actions → GitHub Pages

Do not add dependencies without a stated reason in the PR description. No global state library: the app store is a small typed store over `useSyncExternalStore`.

## Architecture in one screen

See `docs/ARCHITECTURE.md` for the full design. The non-negotiable boundaries:

1. **Components render; services decide.** No business logic in React components. Components read from the store via selectors and call commands from the command registry.
2. **Command registry (`src/app/commands.ts`)** is the only way UI triggers actions. Menus, the mobile action drawer, toolbars and keyboard shortcuts all dispatch the same command IDs.
3. **Three execution contexts off the main thread:**
   - **Compiler worker** (long-lived, owns `typescript`): diagnostics, statement analysis, `transpileModule`, debugger instrumentation.
   - **Execution worker** (disposable, one per run, no `typescript`): runs already-transpiled JS from Blob URLs, forwards console/errors, is terminated on Stop.
   - **Preview iframe** (sandboxed, opaque origin): renders HTML/CSS + transpiled JS.
4. **Typed message protocols** for every worker/iframe boundary live in `src/types/protocol/*.ts`. Each message has a `type` discriminant and a request `id`; no untyped `postMessage`.
5. **Persistence goes through `IndexedDBService`.** Nothing else touches `indexedDB` directly.

## Mobile-first and anti-zoom rules (mandatory)

- Viewport meta exactly: `width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover`. This is the shipped value and the default. `useGestureLock` relaxes it to `maximum-scale=5.0, user-scalable=yes` only while "Block Pinch-to-Zoom" is off, and restores it when the setting is turned back on.
- Every `input`, `textarea`, `select` and the CodeMirror content surface computes to **≥ 16px** on mobile viewports. The editor font-size setting cannot go below 16px on mobile (clamp + warning).
- `touch-action: manipulation` globally; `touch-action: pan-x pan-y` on scroll containers.
- `gesturestart` → `preventDefault()` via `useGestureLock`, controlled by the "Block Pinch-to-Zoom" setting (default ON).
- Every interactive control is **≥ 44×44px** hit area.
- Layout uses `100dvh` + `visualViewport`; respect `env(safe-area-inset-*)`. The page itself never scrolls; panels scroll internally.
- Never rely on right-click or hover alone; every action has a tap path.

## Honesty rules

- No fake UI: a control that is visible must do what it says, or it is not shipped.
- Never fabricate debugger data (call stacks, variables). Show only what the trace recorded.
- Never describe the Web Worker as a full security sandbox.
- Never claim tests passed unless they were run in this session. Report failures with output.
- Preserve user source verbatim on export. No formatting, minifying or wrapping.

## Model hierarchy and subagents

Models are pinned to the 5.5 generation at Ian's explicit request (2026-12-04). This overrides `PROMPT.md` §16's "aliases only" guidance:

- **Opus 5.5** (`claude-opus-5-5`): architecture, orchestration, decisions, integration, review. This is the main session; it does not implement features itself.
- **Sonnet 5.5** (`claude-sonnet-5-5`): substantive implementation and engineering.
- **Haiku 5.5** (`claude-haiku-5-5`): small, clear, low-risk fixes and repetitive tasks.

| Classification | Model | Who |
| :--- | :--- | :--- |
| `ARCHITECTURAL_DECISION`, `INTEGRATION_REVIEW` | Opus 5.5 | Orchestrator (main session) |
| `FEATURE_IMPLEMENTATION`, `COMPLEX_ENGINEERING` | Sonnet 5.5 | Feature subagents below |
| `QUICK_FIX`, `DIRECT_EDIT`, `SMALL_SCRIPT`, `REPETITIVE_CHANGE` | Haiku 5.5 | `quick-fix-engineer` |

Subagents in `.claude/agents/`:

- `frontend-editor-developer` — layout, anti-zoom hooks, CodeMirror, Quick-Symbol Toolbar, panels' UI, Userscript/Settings UI.
- `diagnostics-engineer` — Compiler worker diagnostics, statement analysis, fingerprinting, Timeline service.
- `execution-debugger-engineer` — Execution worker, transpile + Blob module graph, console bridge, PreviewService, record-and-replay instrumentation.
- `testing-deployment-engineer` — Vitest/RTL/Playwright setup and suites, Vite config, GitHub Actions/Pages.
- `quick-fix-engineer` (Haiku 5.5) — small, low-risk edits. Must escalate anything bigger.

Every delegated task must state: **Task ID, classification, model alias, objective, allowed files, restricted files, acceptance criteria, required tests.** The orchestrator reviews every Haiku change before it is integrated.

## Commands


```bash
npm ci
npm run dev          # Vite dev server
npm run typecheck    # tsc --noEmit
npm run test         # Vitest (unit + integration)
npm run test:e2e     # Playwright on the built site (desktop + mobile profiles)
# Subset where WebKit isn't installed: PW_PROJECTS=desktop-chromium,mobile-pixel npm run test:e2e
npm run build        # production build to dist/
npm run preview      # serve dist/ with the GitHub Pages base path
```

## Definition of done

A task is done only when implementation, UI wiring, persistence, error handling, passing tests (actually executed), and `ROADMAP.md` / `README.md` updates are all in place. Update the task's status in `ROADMAP.md` in the same PR.

ROADMAP status markers: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked · `[?]` needs decision.

## Working rules

- Read `PROMPT.md` and `ROADMAP.md` before starting a task. Do not regenerate `PROMPT.md` from memory.
- Clean up Workers, listeners, timers and Blob URLs (every `createObjectURL` has an owner that revokes it).
- Confirm destructive operations; surface IndexedDB failures to the user.
- Keep diffs scoped to the task's allowed files.
- **Changelog.** Every PR that changes user-visible behaviour adds one entry at the top of `src/data/changelog.json`: `date` (the UTC merge day), `pr`, a short `title`, and one `changes` line per feature added, changed or removed (1 to 2 lines, user-facing wording). `commit` is the short hash of the merge on main, so the docs thread fills in `pr` and `commit` right after merge in its batched docs PR (authors may leave `commit` as the PR head hash until then; `tests/unit/changelog.test.ts` checks the format). Docs-only, test-only and CI-only PRs may be skipped or folded into a neighbouring entry.
