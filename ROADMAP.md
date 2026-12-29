# JSPro Roadmap

Source of truth for requirements: `PROMPT.md`. Design: `docs/ARCHITECTURE.md`. Update a task's status in the same PR that changes it.

Status: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked · `[?]` needs decision

Agents: **FE** frontend-editor-developer · **DX** diagnostics-engineer · **EX** execution-debugger-engineer · **TD** testing-deployment-engineer (all Sonnet 5.5) · **QF** quick-fix-engineer (Haiku 5.5) · **OR** orchestrator (Opus 5.5). `sonnet`/`haiku`/`opus` below mean these pinned 5.5 models (see CLAUDE.md).

Each task line: **ID — title** · deps · agent/model · *acceptance* · *tests*

---

## Phase 0 — Planning (this PR)

- [x] **P0-01 — Inspect repo, add planning docs** · — · OR/opus · *`PROMPT.md` in root; `CLAUDE.md`, `ROADMAP.md`, `README.md`, `docs/ARCHITECTURE.md`, 5 agents in `.claude/agents/`* · *n/a (docs only)*
- [x] **P0-02 — Approval gate** · P0-01 · Ian · *explicit approval of architecture + roadmap before any scaffolding* · — (approved 2026-12-04)

## Phase 1 — Foundation

- [x] **P1-01 — Vite + React + strict TS scaffold** · P0-02 · TD/sonnet · *`npm run dev/build/typecheck` work; `base` `/JSPro/` in prod; folder layout from ARCHITECTURE §2* · *typecheck + build run*
- [x] **P1-02 — Vitest + RTL + fake-indexeddb setup** · P1-01 · TD/sonnet · *`npm test` runs a smoke test in jsdom* · *smoke test passes*
- [x] **P1-03 — Playwright with Desktop, iPhone/WebKit, Pixel/Chromium** · P1-01 · TD/sonnet · *`npm run test:e2e` loads the app in all 3 projects* · *smoke E2E in 3 profiles*
- [x] **P1-04 — Shared domain types and protocol unions** · P1-01 · OR/opus · *`src/types/*` and `src/types/protocol/{compiler,execution,preview}.ts` per ARCHITECTURE; no `any`* · *typecheck*
- [x] **P1-05 — AppStore + command registry skeleton** · P1-04 · OR/opus · *typed slices, `useStoreSelector`, registry with `id/title/shortcut/when/run`* · *unit tests for store and registry*
- [x] **P1-06 — Anti-zoom foundation** · P1-01 · FE/sonnet · *viewport meta exact; global `touch-action`; 16px input floor CSS; safe-area vars; graphite theme tokens* · *E2E: meta + computed styles on mobile*
- [x] **P1-07 — GitHub Actions CI + Pages deploy** · P1-02, P1-03 · TD/sonnet · *`deploy.yml` runs typecheck → Vitest → Playwright → build → deploy on `main` only* · *workflow green on PR; deploy verified after merge*

## Phase 2 — Mobile-first shell and settings

- [x] **P2-01 — `100dvh` AppLayout + `useVisualViewport`** · P1-06 · FE/sonnet · *no outer page scroll; panels scroll internally; keyboard does not push top bar away* · *E2E mobile scroll + RTL*
- [x] **P2-02 — TopBar, desktop menu bar, mobile action drawer from registry** · P1-05, P2-01 · FE/sonnet · *all items come from commands; disabled when `when` false* · *RTL: menu items dispatch commands*
- [x] **P2-03 — Explorer shell (slide-over mobile, sidebar desktop)** · P2-01 · FE/sonnet · *open/close/resize; state persisted* · *E2E open/close/persist on mobile + desktop*
- [x] **P2-04 — Right-side Preview Panel shell** · P2-01 · FE/sonnet · *collapsible with `PREVIEW` handle (desktop) / header toggle (mobile); width + state persisted* · *E2E*
- [x] **P2-05 — Bottom Dock shell with 5 tabs + drag resize** · P2-01 · FE/sonnet · *title bar visible when collapsed; touch + mouse resize; height persisted; badge slot* · *RTL + E2E resize*
- [x] **P2-06 — SettingsService + Settings drawer** · P1-05 · FE/sonnet · *only settings with implemented effect are shown; persisted; font-size clamp ≥16px on mobile with warning* · *unit + RTL*
- [x] **P2-07 — `useGestureLock` wired to setting (default ON)** · P2-06 · FE/sonnet · *toggle adds/removes `gesturestart` listener live* · *E2E toggle on WebKit*
- [x] **P2-08 — Status bar** · P2-01 · FE/sonnet · *shows cursor, language, execution status from store* · *RTL* — the cursor position and language were missing until PR 127

## Phase 3 — Editor and file management (complete)

- [x] **P3-01 — IndexedDBService + schema v1** · P1-04 · DX/sonnet · *stores per ARCHITECTURE §4; typed errors surfaced to UI* · *unit (fake-indexeddb) incl. failure paths*
- [x] **P3-02 — ProjectService + FileService (CRUD, folders, rename, delete)** · P3-01 · DX/sonnet · *multi-project; path uniqueness; confirm on destructive ops; wire `IndexedDBService.onError` to a user-visible notification (carried over from P3-01)* · *unit + integration*
- [x] **P3-03 — CodeMirror editor + per-tab EditorState cache** · P2-01 · FE/sonnet · *JS/TS/JSX/TSX/JSON/HTML/CSS; folding, brackets, search, line numbers; tab switch keeps content, cursor, scroll, history* · *RTL + E2E tab switching*
- [x] **P3-04 — Editor tabs with dirty indicators + unsaved-change guard** · P3-02, P3-03 · FE/sonnet · *`*` on dirty; never silently discard* · *RTL*
- [x] **P3-05 — Debounced autosave + restore on reload** · P3-02, P3-04 · DX/sonnet · *autosave setting + interval honored; reload restores projects, open tabs, active file* · *integration + E2E reload*
- [x] **P3-06 — Quick-Symbol Toolbar** · P3-03 · FE/sonnet · *above keyboard via visualViewport; insert without blurring; visibility setting (Auto/On/Off)* · *RTL insertion + E2E mobile*
- [x] **P3-07 — Explorer CRUD UI with touch action menus** · P2-03, P3-02 · FE/sonnet · *create/rename/delete files & folders; long-press/⋯ menu; confirmation dialogs* · *RTL + E2E*
- [x] **P3-08 — Import files + export file + export project ZIP** · P3-02 · EX/sonnet · *byte-exact round trip; JSZip* · *unit: import/export preserves source exactly*
- [x] **P3-09 — Edit commands (undo/redo/find/replace/select all)** · P3-03, P2-02 · FE/sonnet · *wired via registry + shortcuts; Find reachable by tap from the More drawer* · *RTL*
- [x] **P3-10 — In-memory fallback when IndexedDB is unavailable** · P3-01, P3-02 · DX/sonnet · *when IndexedDB is unavailable, offer a clearly labelled unsaved in-memory mode; the label stays visible while active; nothing is silently lost* · *unit (fake-indexeddb failure) + RTL*
- [x] **P3-11 — Toasts clear the Quick-Symbol Toolbar on mobile** · P3-06, P3-04 · QF/haiku · *toast stack offset above the toolbar on mobile viewports; toasts never cover toolbar keys* · *RTL + E2E mobile*
- [x] **P3-12 — Autosave controls in Settings drawer** · P2-06, P3-05 · FE/sonnet · *expose `autosaveEnabled` and `autosaveDebounceMs` in the Settings drawer; each control takes effect when changed* · *RTL*

## Phase 4 — Execution, preview, diagnostics (complete)

- [x] **P4-01 — Spike: opaque-origin preview with data-URL import map** · P1-04 · EX/sonnet · *works on iPhone/WebKit + Chromium, or fallback chosen and ARCHITECTURE §6 updated* · *E2E proof on all 3 profiles*
- [x] **P4-02 — Compiler worker host + transpile endpoint** · P1-04 · EX/sonnet · *`transpileModule` for ts/tsx/jsx; returns JS + import specifiers + source maps* · *unit*
- [x] **P4-03 — Execution worker + Blob module graph** · P4-02 · EX/sonnet · *relative imports across folders; cycle detection; Blob URLs revoked on finish/stop* · *unit + E2E multi-file run*
- [x] **P4-04 — ExecutionService lifecycle + Run/Stop commands** · P4-03, P2-02 · EX/sonnet · *Idle/Starting/Running/Stopping/Completed/Failed; duration; clean re-runs; entry file setting* · *unit + E2E stop infinite loop*
- [x] **P4-05 — Console bridge, serializer, Console tab** · P4-04, P2-05 · EX/sonnet (bridge) + FE/sonnet (UI) · *all listed console methods, errors, rejections; expandable values; preserve-between-runs setting; error badge* · *unit serializer + RTL*
- [x] **P4-06 — PreviewService + live preview** · P4-01, P2-04 · EX/sonnet · *renders HTML/CSS/transpiled JS; manual + debounced auto refresh; console forwarding; "no index.html" state with one-tap create* · *E2E*
- [x] **P4-07 — Diagnostics in Compiler worker** · P4-02 · DX/sonnet · *parser/compiler/semantic/heuristic diagnostics with exact ranges; lib d.ts lazy-loaded; versioned + debounced* · *unit*
- [x] **P4-08 — Problems tab + editor lint markers** · P4-07, P3-03 · FE/sonnet · *filter by severity, group by file, tap to navigate + highlight; tooltips on tap* · *RTL + E2E navigate*
- [x] **P4-09 — Statement analysis + Statements tab** · P4-07 · DX/sonnet (analysis) + FE/sonnet (UI) · *AST statements with ranges + classification; First/Prev/Next/Last; highlight* · *unit + RTL*
- [x] **P4-10 — Format Document (TS formatter in Compiler worker)** · P4-02, P3-09 · DX/sonnet (formatter) + FE/sonnet (command) · *JS/TS formatting via the Compiler worker; Format Document command in Edit menu and mobile drawer; source outside the formatter is untouched* · *unit + RTL*
- [x] **P4-11 — Lazy-load CodeMirror and split the entry bundle** · P3-03 · FE/sonnet · *entry chunk under 600 kB (raised from 450 kB in PR #55), enforced by `npm run check:bundle` in CI; commands and toolbar reach CodeMirror only through `EditorSession`* · *build check + unit*
- [x] **P4-12 — Mac Find and Replace shortcut + touch folding** · P3-09 · QF/haiku · *Find and Replace uses Cmd+Option+F on Apple and Ctrl+H elsewhere (restored by PR 32); fold gutter hidden on touch, with Fold/Unfold at Cursor in the Edit menu and More drawer; desktop keeps the gutter* · *unit*
- [x] **P4-13 — Store slices + Bottom Dock tab scaffold** · P2-05 · QF/haiku · *execution state moved into `src/app/slices/`; Bottom Dock tabs in `src/components/BottomDock/tabs/`* · *unit + RTL*

## Post-Phase-4 changes

- [x] **Bottom-dock tab strip locked to horizontal scrolling** · PR #38
- [x] **Editor context menu and Console actions menu** · PR #39 (adds reusable `ContextMenu`)
- [x] **Navigation keys mode for the Quick-Symbol toolbar** · PR #40
- [x] **Editor caret made visible (2px accent line)** · PR #41
- [x] **Menus organized, with submenus** · PR #42
- [x] **Collapse bottom dock when the mobile keyboard opens** · PR #51
- [x] **New-version notifier with refresh dialog** · PR #53
- [x] **Lazy-load Debugger and Timeline tabs, first-load splash, 600 kB budget** · PR #55

## Phase 5 — Debugger and timeline (complete)

- [x] **P5-01 — Instrumentation transformer** · P4-02 · EX/sonnet · *step/enter/exit hooks; scope-aware locals with TDZ safety; source positions preserved* · *unit snapshot of transformed output*
- [x] **P5-02 — Trace runtime + step cap** · P5-01, P4-03 · EX/sonnet · *records frames, stack, locals; cap from setting halts infinite loops; partial trace on exception* · *unit*
- [x] **P5-03 — BreakpointManager + gutter** · P3-03 · EX/sonnet + FE/sonnet · *tap gutter toggles; persisted per file; survives edits by line mapping* · *unit + RTL*
- [x] **P5-04 — TracePlayer + Debugger tab** · P5-02, P5-03, P2-05 · EX/sonnet + FE/sonnet · *Forward/Back/Over/Into/Out, next/prev breakpoint, call stack, variables, exception; editor highlight* · *unit navigation + E2E record & step*
- [x] **P5-05 — Fingerprinting + DiagnosticTimelineService** · P4-07, P3-01 · DX/sonnet · *all 7 event types; debounced, deduped; persisted per project; auto-record setting* · *unit fingerprint stability + diffing*
- [x] **P5-06 — Timeline tab** · P5-05, P2-05 · FE/sonnet · *filter by severity/type/file/time; tap to navigate with "location shifted" note; clear* · *RTL*
- [x] **P5-07 — Debugger + timeline slice scaffold** · — · QF/haiku · *`src/app/slices/debugger.ts` and `timeline.ts` with state shapes and empty actions, wired into `appStore.ts`; no behavior change* · *unit (initial state)*
- [x] **P5-08 — Quick-toolbar mode command + Analyze Code** · — · QF/haiku · *`view.toggleQuickToolbarMode` switches `quickToolbarMode` (symbols ↔ navigation) from View menu and More drawer; `run.analyze` runs an immediate analysis and opens Problems, disabled while an analysis is running* · *RTL/unit*

## Phase 6 — Userscripts (complete)

- [x] **P6-01 — Metadata parser/serializer** · P1-04 · EX/sonnet · *all listed directives, multiples, unknown directives preserved, round-trip exact* · *unit round-trip*
- [x] **P6-02 — Userscript Editor UI** · P6-01, P2-01 · FE/sonnet · *edit metadata fields + preview header; modal/slide-over* · *RTL*
- [x] **P6-03 — Userscript exports** · P6-01 · EX/sonnet · *Export JS, `.user.js`, Open in New Tab (Blob `text/javascript;charset=utf-8`, popup-blocker handling, delayed revoke), Copy, Export without metadata, ZIP* · *unit exact bytes + MIME; E2E download*
- [x] **P6-04 — Userscript slice + command scaffold** · — · QF/haiku · *`userscript` slice (editorOpen, targetFileId, open/close); empty `userscriptCommands.ts` and `userscriptExportCommands.ts`, each registered once from `registerCoreCommands`* · *unit (initial state)*
- [x] **P6-06 — Compiled export for TypeScript userscripts** · P6-01, P6-03 · EX/sonnet · *`.ts`/`.tsx`/`.jsx` userscripts export compiled JavaScript via `CompilerClient.transpile`; metadata header copied exactly on top; warning when output still has import/export* · *unit*

## Phase 6B — Projects, templates and GitHub import (complete)

Added 2026-12-07 at Ian's request (beyond PROMPT.md). Plan: `plans/phase-github-templates-plan.md` in the project files.

- [x] **P6B-01 — Projects slice + command scaffold** · — · QF/haiku · *`projects` slice wired into `appStore.ts`; empty `registerProjectCommands` and `registerGitHubImportCommands`; File menu slots for `project.new`, `project.open`, `project.importGitHub`; optional `Project.source` type; no visible change* · *unit (initial state)*
- [x] **P6B-02 — Template catalog** · P6-01 · FE/sonnet · *file templates (Blank, TS/JS module, TS class, React TSX/JSX via CDN, HTML page, CSS, JSON, JS and TS userscript, web page script) and project templates (Empty, Starter, TypeScript console, Web page, Userscript, React via CDN); starter project comes from the catalog unchanged* · *unit: names valid, scripts transpile, entries exist; integration run*
- [x] **P6B-03 — New Project wizard + project switcher** · P6B-01, P6B-02 · FE/sonnet · *`project.new`, `project.open`, `project.rename`, `project.delete`; template cards; switcher with rename/delete (confirmed); edits saved on switch; Explorer header opens switcher* · *RTL + E2E desktop and Pixel*
- [x] **P6B-04 — GitHub import service** · — · EX/sonnet · *public repos via REST trees API + raw.githubusercontent.com pinned to the commit; private repos via token (session only, never stored) and the blobs API; branch and subfolder; caps 300 files / 1 MB each / 20 MB; unsupported, binary, LFS, submodule, symlink and clashing files skipped and reported; byte-exact; half-made project deleted on failure or cancel* · *unit with stubbed fetch*
- [x] **P6B-05 — New File template chooser** · P6B-01, P6B-02 · FE/sonnet · *New File offers templates; typing a name and pressing Enter still creates a blank file* · *RTL + E2E mobile*
- [x] **P6B-06 — GitHub import dialog** · P6B-01, P6B-03, P6B-04 · FE/sonnet · *`project.importGitHub`: repo URL or owner/repo, branch, subfolder, project name, optional session-only token, preview of imported and skipped files, progress + Cancel, plain-word errors incl. rate-limit reset time; disabled offline* · *RTL + E2E with mocked GitHub routes*

## Phase 6C — Push to GitHub and credential vault (complete)

Runs before Phase 7. Plan: `plans/phase6c-plan.md`.

- [x] **P6C-01 — Vault and push scaffold** · — · QF/haiku · *types and protocol for vault and git; `vault` and `git` slices; empty command registrations; Settings fields for attempt limit (5) and auto-lock (15 min); no visible change* · *unit (initial state, settings validation)*
- [x] **P6C-02 — Vault crypto core** · — · EX/sonnet · *pure vault crypto: Argon2id via `hash-wasm` (D-F), wrapped master key (non-extractable), per-credential magic-header containers, encrypted manifest, KDF floor checks; every failure maps to wrong-password or tampered* · *unit: round trip, every byte flipped, swapped containers, below-floor params*
- [x] **P6C-03 — Vault worker and client** · P6C-01, P6C-02 · EX/sonnet · *Vault worker owns keys and authenticated GitHub fetches; attempt counter (wipe at limit), tamper wipe, origin allow-list; IndexedDB v2 `vault` store; auto-lock; lock terminates the worker* · *integration: lifecycle, wipes, token never in replies or store*
- [x] **P6C-04 — Credential vault UI** · P6C-03 · FE/sonnet · *Settings > Security: create, unlock, add/replace/delete GitHub token, change password, lock, erase (confirmed); lock indicator in TopBar* · *RTL + E2E desktop and Pixel; token never in DOM or IndexedDB plaintext*
- [x] **P6C-05 — GitHub push service** · — · EX/sonnet · *commits through the REST git data API (trees, commits, refs, pulls); no force push; moved branch goes to a new-branch path; baseline `source.files` blob SHAs; cancel until the ref update* · *unit with stubbed fetch for every branch and error*
- [x] **P6C-06 — Import uses saved token** · P6C-03 · FE/sonnet · *GitHub import offers a saved vault token next to the session-only field* · *RTL + E2E saved-token path*
- [x] **P6C-07 — Commit and push dialog** · P6C-03, P6C-05 · FE/sonnet · *Commit & Push: changed files, message, branch, optional PR, progress and Cancel, plain-word errors* · *RTL + E2E with mocked GitHub routes on desktop and Pixel*

## Phase 6D — Language-aware diagnostics (P6D-03 deferred)

Added 2026-12-10 at Ian's request. Runs alongside Phase 6C, before Phase 7. Plan: `plans/phase6d-plan.md`.

- [x] **P6D-01 — AnalysisPolicy + analyzer integration** · — · DX/sonnet · *pure `AnalysisPolicy.ts` (modes, case-insensitive language detection incl. .cjs, @ts-check/@ts-nocheck, per-mode drop/downgrade tables); analyze.ts routes every TS diagnostic through it; parser diagnostics unfiltered; JS denylist removed* · *unit + integration: spec §9 matrix, directive parsing, TS unchanged in every mode*
- [x] **P6D-02 — Per-project analysis mode UI** · P6D-01 · FE/sonnet · *`Project.analysisMode` (JavaScript / JavaScript + type checking), Settings > Diagnostics selector, StatusBar effective-mode indicator (.ts/.tsx fixed "TypeScript (strict)"), re-analysis on change* · *RTL + E2E desktop and Pixel*
  Note: the selector sits in the Diagnostics group of today's Settings drawer (PR 92); P6E-02 moves it, unchanged, into the sidebar's Diagnostics section.
- [ ] **P6D-03 — Spike: separate JS/TS LanguageServices** · P6D-02 · OR/opus · *go/no-go note with measurements* · —
  Deferred past 1.0 by Ian (D-N, 2026-12-12); listed as a remaining item in the final report.

## Phase 6E — Themes and Settings sidebar (complete)

Runs before Phase 7. Plan: `plans/phase6e-plan.md`.

- [x] **P6E-01 — Theme tokens and ThemeService** · — · FE/sonnet · *per-theme token CSS, editor overlays and syntax colours on tokens, `dark` compartment, scrim/shadow tokens, theme registry, ThemeService (data-theme, meta tags, boot mirror), comment colour to AA* · *unit: contrast for every theme, ThemeService; E2E no wrong-theme flash*
- [x] **P6E-02 — Settings sidebar dialog** · P6C-04 · FE/sonnet · *section registry and shared controls; wide: modal with vertical tablist; phone: list then detail with Back; open-at-section (`vault.manage` → Security); existing controls moved unchanged* · *RTL + E2E desktop and Pixel*
- [x] **P6E-03 — Light and high-contrast themes** · P6E-01, P6E-02, D-J · FE/sonnet · *themes per D-J, Match system, Appearance theme picker with live switch* · *contrast unit, RTL, E2E switch + reload + prefers-color-scheme*
- [x] **P6E-04 — Expose wired settings** · P6E-02 · QF/haiku · *font family, tab size, line wrapping, diagnostics delay, preview auto-refresh, keep console* · *RTL per control*

## Phase 7 — Integration and mobile polish (complete)

- [x] **P7-01 — Command coverage audit** · Phases 2–6E · OR/opus · *every PROMPT §5 menu item is a working command with shortcut where sensible* · *RTL table test over registry*
- [x] **P7-02 — Mobile audit suite** · Phases 2–6E · TD/sonnet · *16px inputs, 44px targets, touch-action, gesture lock, dvh, drawers, dock persistence on all mobile profiles* · *E2E audit green*
- [x] **P7-03 — Fix audit findings** · P7-02 · QF/haiku (reviewed by OR) · *all audit failures resolved* · *re-run failing audit cases*
- [x] **P7-04 — Cross-panel navigation** · Phases 2–6E · FE/sonnet · *diagnostic/statement/timeline/frame selection activates tab, scrolls, selects, highlights; keyboard operable; toast on missing file or stale location* · *E2E flows*
- [x] **P7-06 — Accessibility pass** · Phases 2–6E, D-E · FE/sonnet · *axe on every surface (fail on serious/critical), accessible names, dialog focus trap and restore, Escape closes, live regions* · *E2E a11y suite*
- [x] **P7-07 — Perf + main-thread TS guard** · Phases 2–6E · TD/sonnet · *build check fails if an entry chunk contains TypeScript compiler code; first analysis starts after first paint* · *unit test for the check script*
  Note: P7-04 was split into P7-04, P7-06 and P7-07 (`plans/phase7-plan.md`).
  Follow-up (PR 105, done): the tab close button is one control after the tab strip and closes the active tab; the Explorer ⋯ is one control after the tree and acts on the selected row. Long press and right-click still open the menu on any row.
  The real-iPhone VoiceOver check moved to P8-04 (Ian's real-device checklist).

## Phase 8 — Final verification and deployment

Plan: plans/phase8-plan.md. Decisions (Ian, 2026-12-12): D-M live checks run as a post-deploy CI smoke job, and the cloud environment may reach the live site; D-N defer P6D-03; D-O release 1.0.0.

- [x] **P8-01 — Full verification run** · Phase 7 · TD/sonnet · *typecheck, Vitest, Playwright desktop and Pixel with retries 0 and repeat-each 3, build, bundle and TS guard, npm audit; findings file only* · *full suite* — 1241 unit, 813 e2e passed, 0 failed; one CI-only WebKit flake fixed in PR 108
- [x] **P8-02 — Live site smoke test** · D-M · TD/sonnet · *`tests/smoke/live.spec.ts`; runs in PR CI against `vite preview` and after each deploy against the live URL (`smoke-live`), waiting for `version.json` to match the commit* · *smoke on 3 profiles* — PR 107; first green `smoke-live` on main run 49028268015 (commit bf78674): 24 of 24 tests on desktop Chromium, iPhone WebKit and Pixel Chromium
- [x] **P8-03 — README fact sheet** · P8-01, P8-02 · OR/opus, applied by QF/haiku · *README matches main* · — PR 109
- [x] **Out of roadmap — About dialog changelog** · — · FE/sonnet · *changelog in the About dialog from `src/data/changelog.json`, backfilled from git history; new entries per the CLAUDE.md Changelog convention* · *unit: format check* — PR 110
- [x] **Out of roadmap — Built-in test suite** · — · FE/sonnet · *Help > Load Test Suite creates a project with a 93-test self-checking script, a TypeScript version and demos for Record & Trace, Problems and runtime errors* · *unit and e2e* — PR 120
- [x] **Out of roadmap — Spec-gap fixes** · — · FE/sonnet · *four gaps found against PROMPT.md* · *unit and e2e* — PR 125 gutter markers for errors and warnings (PROMPT §6); PR 126 `.cjs` files are runnable and checked in Problems (PROMPT §7); PR 127 completes P2-08 with cursor position and language in the status bar; PR 128 marks unsaved files in the Explorer
- [~] **P8-04 — Real-device checklist** · P8-02 · Ian · *iPhone Safari (and Android Chrome) checklist in the plan appendix, including VoiceOver* · *manual* — Ian ran it on an iPhone on 2026-12-29: 8 of 9 items passed, including VoiceOver. The pinch item failed (pinch could not zoom with the lock off), which led to PR 130. Still open: Ian confirms on the iPhone that pinch zoom works with the lock off and that Full-width landscape (PR 131) behaves.
- [x] **Out of roadmap — iPhone checklist follow-ups** · — · FE/sonnet · *PR 130 pinch zoom works when Block Pinch-to-Zoom is off; PR 131 Settings > Appearance > Full-width landscape (default off); PR 132 Fold All and Unfold All in Edit > Folding and the editor menu* · *unit and e2e*
- [ ] **P8-05 — Final report** · P8-03, P8-04 · OR/opus · *report per PROMPT §23 in `plans/final-report.md`; nothing unverified reported as passing* · —
- [ ] **P8-06 — Release 1.0.0** · P8-05, D-O · QF/haiku · *`package.json`, `package-lock.json` and `APP_VERSION` at 1.0.0; Ian tags `v1.0.0` after a green deploy* · *appInfo unit test*

---

## Decisions

- [x] **D-A** — Refinements in `docs/ARCHITECTURE.md` §11 approved 2026-12-04.
- [x] **D-C** — `typescript` pinned to 6.0.x (last JS compiler release; 7.x is the native Go port with no in-browser Compiler API). See ARCHITECTURE D8.
- [x] **D-D** — *Superseded by D-G.* GitHub tokens for private-repo import are session only: kept in memory for the import, never written to IndexedDB or localStorage (Ian, 2026-12-07). The zipball/codeload endpoint has no CORS, so import uses the REST trees API and raw.githubusercontent.com.
- [x] **D-F** — The credential vault derives its key with Argon2id (m=64 MiB, t=3, p=1) via `hash-wasm`, not PBKDF2 (Ian, 2026-12-07). This adds one small runtime dependency, lazy-loaded into the Vault worker.
- [x] **D-G** — A GitHub token may be stored only inside the credential vault, encrypted. The session-only entry stays available wherever a token is asked for (supersedes D-D; Ian, 2026-12-07).
- [x] **D-H** — In JavaScript analysis mode, "possibly null" diagnostics (TS18047, 18048, 18049, 2531, 2532, 2533, 2722) and TS2339 are shown as warnings. They stay errors under @ts-check, JavaScript + type checking, and TypeScript (Ian, 2026-12-10).
  Amended 2026-12-12 (Ian, PR 116): in JavaScript mode TS2367, TS2678, TS2871 and TS2869 are also warnings, with the same exceptions. Warnings, never errors, can be hidden per project from a Problems tab context menu.
- [x] **D-I** — The analysis-mode selector offers two options: JavaScript and JavaScript + type checking. .ts/.tsx files are always TypeScript (strict), shown in the indicator and not selectable (Ian, 2026-12-10).
- [x] **D-J** — Built-in themes: Dark Graphite (default), Light, High Contrast (dark), and Match system (Ian, 2026-12-10).
- [x] **D-K** — Built-in themes only; no custom themes (Ian, 2026-12-10).
- [x] **D-L** — Settings has seven sidebar sections: Appearance, Editor, Files, Run & Debug, Diagnostics, Security, General (Ian, 2026-12-10).
- [x] **D-B** — GitHub Pages: set repository Settings → Pages → Source to "GitHub Actions" before P1-07 merges (manual, one-time). First deploy from `main` succeeded 2026-12-04.
