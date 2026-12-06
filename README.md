# JSPro

A mobile-first, browser-based JavaScript and TypeScript IDE. Write, run, preview, analyze and step through code on a phone, tablet or desktop, with everything running in the browser and hosted as a static site on GitHub Pages.

> **Status: Phase 3 (editor and files) and Phase 4 (execution, preview, diagnostics) complete.** The responsive workspace shell is in place: top bar and menus, slide-over/sidebar Explorer, right-side Preview Panel, resizable Bottom Dock, status bar, and a persisted Settings drawer (pinch-zoom lock, editor font size, autosave on or off and its delay). The CodeMirror 6 editor is live with per-tab undo history. A Quick-Symbol Toolbar sits above the on-screen keyboard; its visibility (Auto on touch, Always On, Always Off) is set in Settings. The Edit menu (Undo, Redo, Find, Find and Replace, Select All) is also in the mobile More drawer. Editor tabs show `*` on unsaved files and ask before closing over unsaved edits. The Explorer creates, renames and deletes files and folders from the ⋯ menu or a long press. Import and export cover single files and a project ZIP. Edits autosave after a short pause, and a reload restores your active project, open tabs, active file and cursor position. Save (Ctrl/⌘+S) also writes to IndexedDB, as does leaving or hiding the page. If IndexedDB is unavailable, for example in private browsing or with storage blocked, JSPro switches to an in-memory mode: it still works, nothing is saved, a banner says so, and you can export the project as a ZIP. Run and Stop (F5 and Shift+F5) work from the Debug menu, the More drawer and the top bar. Settings > Run has an entry-file option; otherwise JSPro runs the active runnable file, then `main.ts`, then the first runnable file. Format Document (Alt+Shift+F) formats JS and TS files, keeps semicolons and line endings, uses your Tab size, and refuses files with syntax errors. The Problems tab lists diagnostics, which are also marked in the editor, and tapping a marker shows its details. The Console tab shows output and errors from runs and from the live preview, with a Keep between runs toggle. The live preview renders `index.html` in a sandboxed frame, refreshing manually or automatically. The Statements tab lists the statements in the active file with their parse status (Parsed Successfully, Contains Syntax Error, Contains Warning or Cannot Confidently Classify); parsing does not prove the code runs correctly. See [`ROADMAP.md`](ROADMAP.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

**Editing, menus and the toolbar.** Long-press or right-click in the editor opens a context menu. The Console has an actions menu for clearing output and keeping it between runs. Menus are grouped by category: File > Export, Edit > Folding, and View > panels are submenus, and the Debug menu is now labelled Run. The Quick-Symbol Toolbar has a toggle at its far left that switches between symbols and navigation keys (arrows, Del, Home, End, PgUp and PgDn). Navigation keys repeat while held, and the choice is saved.

## Planned features

- CodeMirror 6 editor (JS, TS, JSX, TSX, JSON, HTML, CSS) with tabs, per-tab undo history and a Quick-Symbol Toolbar above the mobile keyboard
- Multiple projects with files and folders, persisted in IndexedDB with autosave
- Run JS/TS in a Web Worker with relative imports between project files and a full console
- Live, sandboxed HTML/CSS/JS preview panel
- TypeScript-powered diagnostics, a Problems panel and AST statement navigation, computed in a background worker
- Record-and-replay debugger: step forward and backward through a recorded trace, with breakpoints, call stack and variables
- Diagnostics Timeline showing how problems appear and get fixed as you edit
- Userscript (Tampermonkey/Violentmonkey) editing and export
- Import/export files and ZIP projects

## Mobile-first

Built for iOS Safari and Android Chrome first: 16px minimum input sizes and a configurable pinch-zoom lock to stop accidental zoom, 44×44px touch targets, `100dvh` layout that survives the virtual keyboard, and slide-over panels. On mobile, toasts stack above the Quick-Symbol Toolbar so they never cover its keys.

## Development

Requires Node 22+.

```bash
npm ci
npm run dev          # http://localhost:5173/
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit + integration
npm run test:e2e     # Playwright against the production build at /JSPro/
npm run build        # dist/
npm run preview      # serve dist/ at http://localhost:4173/JSPro/
```

E2E runs three projects: `desktop-chromium`, `mobile-iphone` (WebKit) and `mobile-pixel`. Install browsers with `npx playwright install --with-deps chromium webkit`, or run a subset with `PW_PROJECTS=desktop-chromium,mobile-pixel npm run test:e2e`.

## Code layout

Bottom Dock tabs live in `src/components/BottomDock/tabs/`, and store slices live in `src/app/slices/` (the execution slice is in `src/app/slices/execution.ts`).

## Deployment

`.github/workflows/deploy.yml` typechecks, tests (Vitest + Playwright on all three profiles) and builds every pull request, and deploys `main` to GitHub Pages only when every step passes. Repository Settings → Pages → Source must be set to "GitHub Actions".

## Known limitations (by design)

- No backend: everything runs in your browser.
- Code runs in a Web Worker, which is **not** a full security sandbox; it can make network requests and an infinite loop runs until you press Stop.
- Bare npm imports (`import x from "lodash"`) are not resolved; relative imports and full `https://` URLs are.
- The debugger records a trace and replays it; it cannot pause live code (GitHub Pages cannot enable `SharedArrayBuffer`).
- The Quick-Symbol Toolbar's docking above the on-screen keyboard depends on `visualViewport` geometry and is not covered by end-to-end tests; the iPhone/WebKit profile runs only in CI.
- Restored sessions do not include undo history.
- Explorer cannot yet move files by drag or delete whole projects from the UI.
- Import does not yet accept ZIP files or import into a chosen folder. Non-UTF-8 files and unsupported extensions are skipped with a warning.
- On phones, tapping a Bottom Dock tab while the editor is focused can miss, because the Quick-Symbol Toolbar hides on blur and shifts the dock.
- The Console does not yet apply `%s` or `%o` format substitution, and entries have no source locations.
- The live preview has no binary assets such as images, no CSS `@import`, no non-literal dynamic `import()`, and no source maps. Closing the Preview panel discards the frame, so reopening it re-runs the page.

## Project docs

- [`PROMPT.md`](PROMPT.md) — product requirements (source of truth)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — design and module boundaries
- [`ROADMAP.md`](ROADMAP.md) — phased tasks and status
- [`CLAUDE.md`](CLAUDE.md) — instructions for Claude Code
