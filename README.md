# JSPro

A mobile-first, browser-based JavaScript and TypeScript IDE. Write, run, preview, analyze and step through code on a phone, tablet or desktop, with everything running in the browser and hosted as a static site on GitHub Pages.

Try it: [iant89.github.io/JSPro](https://iant89.github.io/JSPro/). Nothing to install; your projects are saved in your browser.

> **Status: Phases 1 to 7 complete; Phase 8 (final verification and release) in progress. Live at https://iant89.github.io/JSPro/.** The responsive workspace shell is in place: top bar and menus, slide-over/sidebar Explorer, right-side Preview Panel, resizable Bottom Dock, status bar, and a persisted Settings dialog (pinch-zoom lock, editor font size, autosave on or off and its delay). The CodeMirror 6 editor is live with per-tab undo history. A Quick-Symbol Toolbar sits above the on-screen keyboard; its visibility (Auto on touch, Always On, Always Off) is set in Settings. The Edit menu (Undo, Redo, Find, Find and Replace, Select All) is also in the mobile More drawer. Editor tabs show `*` on unsaved files and ask before closing over unsaved edits. The Explorer creates, renames and deletes files and folders from the ⋯ menu or a long press. Import and export cover single files and a project ZIP. Edits autosave after a short pause, and a reload restores your active project, open tabs, active file and cursor position. Save (Ctrl/⌘+S) also writes to IndexedDB, as does leaving or hiding the page. If IndexedDB is unavailable, for example in private browsing or with storage blocked, JSPro switches to an in-memory mode: it still works, nothing is saved, a banner says so, and you can export the project as a ZIP. Run and Stop (F5 and Shift+F5) work from the Run / Debug menu, the More drawer and the top bar. Settings > Run & Debug has an entry-file option; otherwise JSPro runs the active runnable file, then `main.ts`, then the first runnable file. Format Document (Alt+Shift+F) formats JS and TS files, keeps semicolons and line endings, uses your Tab size, and refuses files with syntax errors. The Problems tab lists diagnostics, which are also marked in the editor, and tapping a marker shows its details. The Console tab shows output and errors from runs and from the live preview, with a Keep between runs toggle. The live preview renders `index.html` in a sandboxed frame, refreshing manually or automatically. The Statements tab lists the statements in the active file with their parse status (Parsed Successfully, Contains Syntax Error, Contains Warning or Cannot Confidently Classify); parsing does not prove the code runs correctly. See [`ROADMAP.md`](ROADMAP.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

**Editing, menus and the toolbar.** Long-press or right-click in the editor opens a context menu, which, like Edit > Folding, has Fold All and Unfold All. The Console has an actions menu for clearing output and keeping it between runs. Right-click or long-press a Console line to copy its text, and every Problems row has a context menu with Copy. A Console line that prints an object, array or JSON string also has a Copy as JSON button; the JSON is approximate (`undefined` becomes `null`, functions and circular references become descriptive strings, and Maps become arrays of pairs). Menus are grouped by category: File > Export, Edit > Folding, and View > panels are submenus, and the Debug menu is now labelled Run / Debug. The Quick-Symbol Toolbar has a toggle at its far left that switches between symbols and navigation keys (arrows, Del, Home, End, PgUp and PgDn). Navigation keys repeat while held, and the choice is saved. On touch devices, switching to navigation keys hides the on-screen keyboard and keeps the toolbar; a Keyboard button in the toolbar brings the keyboard back.

**Debugging and timeline.** The Debugger tab replays a recorded trace (Record & Trace), with Step Forward, Back, Into, Over and Out, first and last, and next and previous breakpoint hit. It shows the call stack, captured locals, any exception and the end reason. Breakpoints are set by clicking a line number on desktop; on touch, tap the gutter to expand it, then tap a line number. F9 (Toggle Breakpoint, in the Run / Debug menu and the More drawer) toggles one at the cursor line. Breakpoints move with edits, are saved per file, and are dropped when their line is deleted. Analyze Code (Run / Debug menu) runs an immediate analysis and opens the Problems tab. The Timeline tab shows how diagnostics appear, change and resolve over time, keeping up to 2,000 events per project; when the oldest are dropped, the tab says so. Automatic timeline recording can be turned off in Settings.

**Mobile, updates and loading.** On phones, when the on-screen keyboard opens, the bottom dock is hidden while the keyboard is open, and comes back, unchanged, when the keyboard closes. When a new version of JSPro is deployed, a dialog offers to refresh, checked every 60 seconds; this can be turned off in Settings. The first load shows a splash screen with the JSPro logo and a progress bar, and the logo fades out when the app is ready (no fade if your device asks for reduced motion). The About dialog has a changelog of what changed, newest first, and the Debugger and Timeline tabs load the first time you open them.

**Userscripts.** File > Userscript exports the file as a `.user.js` or plain JavaScript, keeps the metadata header exactly as written, and can open the result in a new tab. `.ts`, `.tsx` and `.jsx` userscripts export compiled JavaScript (the command titles say "(compiled)"), and the compiled output runs in strict mode. Copy Source copies the file as written. Userscript managers do not load modules, so JSPro warns when the compiled output still has `import` or `export`. A tab opened from a Blob does not trigger a userscript manager install. Open in New Tab needs a metadata block and can be blocked by popup settings; a toast then offers Download instead.

**Userscript Editor.** File > Userscript Editor (and the desktop TopBar button) opens a form for the metadata block of the active `.js`, `.mjs`, `.user.js`, `.ts`, `.tsx` or `.jsx` file. It covers name, namespace, version, description, run-at, and add/remove rows for match, include, exclude, grant, require and resource. Unknown directives are listed read-only and kept. A live preview shows the block. Apply writes the change as one undoable edit, and it is refused if the block changed underneath the editor, so "Reload from file" is the recovery. Files with no block get "Add metadata block". Closing with unapplied edits asks first.

**Projects, templates and GitHub import.** File > New Project opens a wizard with project templates, including a Starter project. File > Open Project opens the switcher, where you can rename a project or delete it after confirmation; the Explorer header's project name also opens it. Deleting the last project creates a fresh Starter project. New File opens a template chooser; typing a name and pressing Enter still creates a blank file. Import from GitHub (File menu, More drawer, or the wizard's GitHub card) takes a repository URL or `owner/repo`, a branch or tag, an optional subfolder and a project name. A token is optional, is kept for this session only and is never stored. The dialog previews which files will be imported and which skipped, and shows progress with Cancel; a cancelled or failed import leaves no new project behind. Import is disabled offline.

**Credential vault and Commit & Push.** The Credential Vault section in Settings sets up a vault: a password you choose encrypts any GitHub tokens you save, and the password is never stored. The Credential Vault submenu offers Manage, plus Unlock or Lock depending on its state. Once a vault exists, a lock icon in the top bar shows whether it is locked (the icon is hidden on very narrow screens). The vault locks after an idle timeout, and it erases itself after too many wrong passwords or if its data is changed outside JSPro. Forgetting the password means no recovery. File > Commit & Push… is available for projects imported from GitHub while you are online. It commits changed files to the imported branch, or to a new branch, and can open a pull request. It never force-pushes, and if the branch has moved upstream it requires a new branch. The token is either a saved vault token (unlock first) or one you enter once.

The GitHub import dialog can also use a token saved in the credential vault: choose Use saved token (unlock inline), or create a vault from the dialog and save the token after a successful import. Saved tokens are used through the vault, so they never reach the page; a typed session-only token still works as before.

**Test suite.** Help > Load Test Suite creates a new "JSPro Test Suite" project. Its entry file, `jspro-test-suite.js`, runs 93 self-checking tests and ends with one RESULT line in the Console. The project also has a TypeScript version, `trace-demo.js` for Record & Trace, `problems-demo.js` for the Problems panel and `runtime-errors.js` for runtime errors.

**Analysis mode.** Settings > Diagnostics sets each project's analysis mode: JavaScript (the default) or JavaScript + type checking. In JavaScript mode, "possibly null" errors, TS2339, and the comparison and always-nullish checks (TS2367, TS2678, TS2871, TS2869) show as warnings, and false errors about a `never` type from empty array literals are dropped; `// @ts-check` and `// @ts-nocheck` in a file override the mode for that file. The status bar shows the effective mode, and .ts and .tsx files always show TypeScript (strict). Warnings, never errors, can be hidden per project from the Problems tab: right-click, long-press, or press the Menu key (or Shift+F10) on a warning, then choose Hide this warning or Hide all TS#### warnings. A Show hidden (n) toggle lists hidden warnings, and they can be shown again. Hidden warnings are left out of the editor markers and the counts. Upper-case extensions such as `.JS` are analyzed, but a relative import that spells an upper-case extension, such as `./A.JS`, does not resolve.

**Themes and Settings.** Settings is a sidebar dialog with seven sections: Appearance, Editor, Files, Run & Debug, Diagnostics, Security and General. Appearance picks a theme: Dark Graphite (the default), Light, High Contrast (dark), or Match system, which follows your device's light or dark and more-contrast settings. Appearance also has Block Pinch-to-Zoom (on by default; turn it off to pinch-zoom the page, while double-tap never zooms) and Full-width landscape (off by default; when on, a rotated phone fills the whole screen, so content near the notch or rounded corners may be partly covered). The editor font family, tab size and line wrapping are in Editor. The diagnostics delay is in Diagnostics, and preview auto-refresh and keeping the console between runs are in Run & Debug.

**Keyboard shortcuts.** Open File is Mod+P, and Keyboard Shortcuts is F1. Debugger keys are Step Over F10, Step Into F11, Step Out Shift+F11, Step Back Shift+F10, and Record & Trace Alt+F5. Analyze Code is Mod+Alt+Shift+A. Arrow keys move between choices in pickers, editor tabs and the theme picker.

## Features

- CodeMirror 6 editor (JS, TS, JSX, TSX, JSON, HTML, CSS) with tabs, per-tab undo history and a Quick-Symbol Toolbar above the mobile keyboard
- Multiple projects with files and folders, persisted in IndexedDB with autosave
- Run JS/TS in a Web Worker with relative imports between project files and a full console
- Live, sandboxed HTML/CSS/JS preview panel
- TypeScript-powered diagnostics, a Problems panel and AST statement navigation, computed in a background worker
- Record-and-replay debugger: step forward and backward through a recorded trace, with breakpoints, call stack and variables
- Diagnostics Timeline showing how problems appear and get fixed as you edit
- Userscript (Tampermonkey/Violentmonkey) editing and export
- Import/export files and ZIP projects
- Multiple projects with a New Project wizard, project templates and a New File template chooser
- Import a GitHub repository (public, or private with a token), and Commit & Push changes back to a branch or a new pull request
- Credential vault: GitHub tokens encrypted with a password you choose, locked after an idle timeout
- Per-project analysis mode: JavaScript, or JavaScript with type checking
- Themes: Dark Graphite, Light, High Contrast, or match your device; Settings in a sidebar with seven sections
- Open File (Mod+P) and a Keyboard Shortcuts reference (F1), with shortcuts for every debugger step
- Accessibility: every surface is scanned with axe in end-to-end tests, dialogs trap and restore focus, Escape closes them, and arrow keys move through tabs, pickers and the file tree

## Mobile-first

Built for iOS Safari and Android Chrome first: 16px minimum input sizes and a configurable pinch-zoom lock to stop accidental zoom (turn it off in Settings to pinch-zoom; double-tap never zooms), 44×44px touch targets, `100dvh` layout that survives the virtual keyboard, and slide-over panels. On mobile, toasts stack above the Quick-Symbol Toolbar so they never cover its keys.

## Development

Requires Node 22+.

```bash
npm ci
npm run dev          # http://localhost:5173/
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit + integration
npm run test:e2e     # Playwright against the production build at /JSPro/
npm run build        # dist/
npm run check:bundle # fails if the entry chunk is over 600 kB
npm run check:ts-guard # fails if the entry chunks contain TypeScript compiler code
npm run preview      # serve dist/ at http://localhost:4173/JSPro/
```

E2E runs three projects: `desktop-chromium`, `mobile-iphone` (WebKit) and `mobile-pixel`. Install browsers with `npx playwright install --with-deps chromium webkit`, or run a subset with `PW_PROJECTS=desktop-chromium,mobile-pixel npm run test:e2e`.

The E2E suite includes a mobile audit (16px inputs, 44×44px targets, touch-action, the pinch-zoom lock and no page scroll on the mobile profiles) and an accessibility suite that runs axe on every surface and fails on serious or critical issues. `npm run test:smoke` runs a short smoke test against the production build, or against any deployed copy when `SMOKE_URL` is set.

## Code layout

Bottom Dock tabs live in `src/components/BottomDock/tabs/`, and store slices live in `src/app/slices/` (the execution slice is in `src/app/slices/execution.ts`).

## Deployment

`.github/workflows/deploy.yml` typechecks, tests (Vitest, Playwright on all three profiles, and the smoke test against `vite preview`) and builds every pull request, and deploys `main` to GitHub Pages only when every step passes. After each deploy, a `smoke-live` job waits until the live site serves the new commit (its `version.json` matches the commit SHA) and then runs the smoke test against the live URL on all three profiles. A failed smoke turns the run red; there is no automatic rollback. Repository Settings → Pages → Source must be set to "GitHub Actions".

**Deploying somewhere other than GitHub Pages.** Builds assume the site lives under `/JSPro/`. To serve it from a domain root (for example on Shipyard), set the build environment variable `JSPRO_BASE=/` (any other path such as `/ide/` also works). Without it, a root-hosted build requests `/JSPro/assets/...`, which 404s, and the page stays on the "Downloading app…" splash.

## Known limitations (by design)

- No backend: everything runs in your browser.
- Code runs in a Web Worker, which is **not** a full security sandbox; it can make network requests and an infinite loop runs until you press Stop.
- Bare npm imports (`import x from "lodash"`) are not resolved; relative imports and full `https://` URLs are.
- The debugger records a trace and replays it; it cannot pause live code (GitHub Pages cannot enable `SharedArrayBuffer`).
- The Quick-Symbol Toolbar's docking above the on-screen keyboard, real pinch and double-tap zoom, and screen readers (VoiceOver, TalkBack) are checked by hand on real devices, not by the automated tests. The iPhone/WebKit test profile runs only in CI.
- Restored sessions do not include undo history.
- Explorer cannot yet move files by drag.
- `.cjs` files run with `require()`, but circular requires are not supported, `require()` cannot load ES modules or packages, and an ES `import` of a `.cjs` file gets the default export (`module.exports`) only.
- Import does not yet accept ZIP files or import into a chosen folder. Non-UTF-8 files and unsupported extensions are skipped with a warning.
- On phones, tapping a Bottom Dock tab while the editor is focused can miss, because the Quick-Symbol Toolbar hides on blur and shifts the dock.
- The Console does not yet apply `%s` or `%o` format substitution, and entries have no source locations.
- The live preview has no binary assets such as images, no CSS `@import`, no non-literal dynamic `import()`, and no source maps. Closing the Preview panel discards the frame, so reopening it re-runs the page.
- The debugger is record-and-replay only. It does not pause live code, shows values as summaries, and reports locals as "not captured" when a per-step or size limit is reached. Closure locals from parameter defaults may show an outer value.
- A trace stays open for pending timeouts only. A pending promise or `fetch` does not keep it open, so code that runs after one settles more than half a second later is not recorded. A running interval can end a trace as "ended after inactivity", which may mean the program has not finished.
- Timeline events for analysis runs have no go-to, and a deleted file's events are not tappable.
- There is no offline install (no web app manifest or service worker); the site needs a connection to load. Once loaded, editing and running code work without one; GitHub import and Commit & Push need a connection.

## Project docs

- [`PROMPT.md`](PROMPT.md) — product requirements (source of truth)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — design and module boundaries
- [`ROADMAP.md`](ROADMAP.md) — phased tasks and status
- [`CLAUDE.md`](CLAUDE.md) — instructions for Claude Code
