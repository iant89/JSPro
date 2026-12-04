# JSPro

A mobile-first, browser-based JavaScript and TypeScript IDE. Write, run, preview, analyze and step through code on a phone, tablet or desktop, with everything running in the browser and hosted as a static site on GitHub Pages.

> **Status: planning.** No application code yet. The architecture and roadmap are awaiting approval. See [`ROADMAP.md`](ROADMAP.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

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

Built for iOS Safari and Android Chrome first: 16px minimum input sizes and a configurable pinch-zoom lock to stop accidental zoom, 44×44px touch targets, `100dvh` layout that survives the virtual keyboard, and slide-over panels.

## Development

Commands become available after Phase 1 scaffolding:

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run test:e2e
npm run build
```

## Deployment

GitHub Actions builds, tests and deploys `main` to GitHub Pages. Repository Settings → Pages → Source must be set to "GitHub Actions".

## Known limitations (by design)

- No backend: everything runs in your browser.
- Code runs in a Web Worker, which is **not** a full security sandbox; it can make network requests and an infinite loop runs until you press Stop.
- Bare npm imports (`import x from "lodash"`) are not resolved; relative imports and full `https://` URLs are.
- The debugger records a trace and replays it; it cannot pause live code (GitHub Pages cannot enable `SharedArrayBuffer`).

## Project docs

- [`PROMPT.md`](PROMPT.md) — product requirements (source of truth)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — design and module boundaries
- [`ROADMAP.md`](ROADMAP.md) — phased tasks and status
- [`CLAUDE.md`](CLAUDE.md) — instructions for Claude Code
