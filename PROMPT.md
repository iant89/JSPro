JSPro - MASTER DEVELOPMENT PROMPT V3

1. PROJECT IDENTITY

Application Name: JSPro
Application Type: Mobile-First Browser-based JavaScript and TypeScript IDE
Inspiration: RunJS
Primary Platform: Mobile Web Browsers (iOS Safari, Android Chrome), scaling seamlessly to Tablets and Desktop
Deployment Platform: GitHub Pages
Frontend Framework: React + TypeScript
Build Tool: Vite
Primary Development Environment: Claude Code

JSPro is a professional, full-screen, mobile-first browser-based JavaScript and TypeScript development environment.

The application should provide an experience similar to a lightweight IDE optimized for touchscreens and mobile viewports—while scaling cleanly to desktop—combining code editing, file management, execution, live HTML/CSS/JS preview, console output, static diagnostics, statement analysis, record-and-replay debugging, and userscript development in one integrated workspace.

The application must be designed as a maintainable, modular software project rather than a collection of loosely connected UI components.

The finished application must run entirely in the browser and be deployable as a static website through GitHub Pages.

There must be no mandatory backend, server-side execution service, or database server.

⸻

2. PRIMARY OBJECTIVES

Build an integrated development environment with the following capabilities:

1. Mobile-first CodeMirror 6 code editor with touch-friendly selection and a quick-symbol toolbar.
2. Strict mobile anti-zoom protection (16px minimum inputs, viewport lock, touch-action, configurable gesturestart lock).
3. Multi-project and multi-file management.
4. Persistent project and file storage (IndexedDB).
5. JavaScript and TypeScript execution (with TS/JSX transpilation and Blob URL relative module resolution).
6. Collapsible right-side Live Preview frame for HTML, CSS, and JS/TS projects.
7. Integrated console with intercepted output.
8. Static syntax and semantic diagnostics (running in a dedicated Web Worker).
9. AST-based statement analysis.
10. Record-and-replay runtime debugging and execution tracing.
11. Breakpoint management.
12. Diagnostics Timeline.
13. Userscript development and export.
14. Importing and exporting files and projects.
15. Configurable editor and application settings.
16. Touch-first action bars, slide-over drawers, and desktop keyboard shortcuts.
17. Automated testing (including mobile Playwright emulation).
18. GitHub Pages deployment.

The application should feel like a cohesive IDE. Features must be connected through shared application state and clearly defined service interfaces.

Do not implement superficial UI controls that appear functional but do not perform their advertised actions.

⸻

3. TECHNOLOGY STACK

Use the following technologies unless a technical limitation justifies an alternative.

Frontend

* React
* TypeScript
* Vite
* CSS or CSS Modules
* Lucide React icons

Code Editor

* CodeMirror 6 (`@codemirror/view`, `@codemirror/state`, `@codemirror/language`, `@codemirror/commands`, `@codemirror/search`, `@codemirror/lint`, `@codemirror/autocomplete`)
* Language packs: `@codemirror/lang-javascript`, `@codemirror/lang-html`, `@codemirror/lang-css`, `@codemirror/lang-json`

Parsing, Transpilation, and Diagnostics

* TypeScript Compiler API (`typescript`) running inside a dedicated Diagnostics Web Worker
* TypeScript AST

Execution

* Web Workers (`type: "module"`)
* `ts.transpileModule` + Blob URL relative import resolution
* Structured worker messaging protocol

Preview

* Sandboxed `<iframe>` (`srcdoc` / Blob URLs)

Persistence

* IndexedDB
* `localStorage` only for small, noncritical preferences if appropriate

Project Export

* JSZip

Testing

* Vitest
* React Testing Library
* Playwright (Desktop + Mobile WebKit/iOS & Android Chrome emulation)

Deployment

* GitHub Actions
* GitHub Pages

Avoid unnecessary dependencies.

Do not introduce a backend, SSR framework, or server-only dependency.

Use strict TypeScript configuration.

Avoid unnecessary use of `any`. Prefer explicit interfaces, types, and well-defined service contracts.

⸻

4. APPLICATION DESIGN (MOBILE-FIRST & ANTI-ZOOM)

4.1 Visual Direction & Mobile-First Ergonomics

Create a professional, mobile-first development environment with a dark graphite theme that scales smoothly to tablets and desktop browsers.

Design characteristics:

* Dark graphite application background.
* Slightly lighter panel surfaces.
* Subtle borders and separators.
* Restrained accent colors.
* Clear visual hierarchy and consistent typography.
* Minimum 44x44px touch targets for all interactive buttons, tabs, and controls.
* Viewport management using `100dvh` and the `visualViewport` API so mobile browser address bars and virtual keyboards do not push the editor or toolbar off-screen.
* Safe-area inset support (`env(safe-area-inset-*)`) for notched mobile devices.
* Avoid unnecessary page scrolling; contain scrolling within individual panels.
* Accessible contrast, visible focus states, and keyboard-operable controls.

4.2 Anti-Zoom Protection (Mandatory)

The goal is to prevent unintended browser zooming across all mobile devices, especially iOS Safari.

Implement all of the following:

1. **16px Minimum Font Size on All Inputs:** Every `<input>`, `<textarea>`, `<select>`, and CodeMirror editor input surface MUST have a computed font size of at least `16px` on mobile viewports to prevent iOS Safari focus-zoom.
2. **Viewport Meta Tag:** Configure `index.html` with:
   `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />`
3. **CSS Touch Action:** Apply `touch-action: manipulation` globally (and `touch-action: pan-x pan-y` on scrollable containers) to disable double-tap-to-zoom.
4. **Configurable Pinch-Zoom Lock (`gesturestart`):** Attach a `gesturestart` event listener calling `event.preventDefault()` to prevent iOS Safari pinch-to-zoom. This behavior MUST be controlled by a toggle in Application Settings (enabled by default) so users can turn it on or off at any time.

4.3 Main Layout

The application consists of:

1. Compact top action bar (Project/Explorer toggle, active file/menu, Run/Stop, Preview toggle, Userscript/Settings).
2. File Explorer (slide-over drawer on mobile; collapsible left sidebar on tablet/desktop).
3. Main CodeMirror 6 editor workspace + open file tabs.
4. Quick-Symbol Toolbar docked above the mobile virtual keyboard (toggleable, visible on touch devices or via settings).
5. Collapsible Right-Side Live Preview Panel (slide-over drawer/panel on mobile; collapsible right split pane on tablet/desktop).
6. Collapsible Bottom Dock with unified tabs:
   * `Console`
   * `Problems`
   * `Statements`
   * `Debugger`
   * `Timeline`
7. Compact status bar (cursor position, language, execution status).

The Explorer, Preview Panel, and Bottom Dock must be independently collapsible, with their states and dimensions persisted.

4.4 Responsive Layout ASCII Mockups

Mobile Portrait View:

+------------------------------------+
| [=] main.ts    [Run] [Prev] [More] |
+------------------------------------+
| main.ts* | utils.ts            [+] |
+------------------------------------+
| 1  const msg = "Hello, JSPro";     |
| 2  function greet(name: string) {  |
| 3    console.log(msg, name);       |
| 4  }                               |
| 5  greet("Mobile");                |
|                                    |
+------------------------------------+
| { } ( ) [ ] ; => " ' ` < > / =     |  <- Quick-Symbol Toolbar
+------------------------------------+
| CONSOLE | PROB | STMT | DBG | TIME |  <- Collapsible Bottom Dock
| [Clear]                 [Collapse] |
| > Hello, JSPro Mobile              |
+------------------------------------+

Tablet / Desktop View:

+------------------------------------------------------------------------+
| [=] JSPro | File Edit View Debug Help | [Run] [Stop] [Userscript] [Prev]|
+-----------+--------------------------------------+---------------------+
| EXPLORER  | main.ts* | index.html | styles.css   | PREVIEW  [↻] [X]    |
|           +--------------------------------------+---------------------+
| [+] [Imp] | 1  const msg = "Hello, JSPro";       |                     |
| v Project | 2  console.log(msg);                 |   (Live Sandboxed   |
|   index   | 3                                    |    HTML/CSS/JS      |
|   main.ts | 4                                    |    iframe output)   |
|   styles  |                                      |                     |
+-----------+--------------------------------------+---------------------+
| CONSOLE | PROBLEMS | STATEMENTS | DEBUGGER | TIMELINE   [Clear] [v]    |
| > Hello, JSPro                                                         |
+------------------------------------------------------------------------+
| Ready                                 TypeScript | UTF-8 | Ln 2, Col 1 |
+------------------------------------------------------------------------+

4.5 Quick-Symbol Toolbar

Provide a horizontal, scrollable touch toolbar positioned directly above the virtual keyboard (using `visualViewport` geometry) when the editor is focused on mobile devices.

Include common coding symbols:
`{ } ( ) [ ] ; : => " ' \` . , = ! ? & | < > / \ Tab`

Tapping a symbol inserts it at the active CodeMirror cursor position without dismissing the mobile keyboard.

4.6 Collapsible Right-Side Preview Panel

The Preview Panel must:

* Be positioned on the right side of the workspace.
* Be independently collapsible (retaining a narrow vertical `PREVIEW` handle on desktop/tablet or a header toggle button on mobile).
* Persist its expanded/collapsed state and width (on desktop/tablet).
* Render a sandboxed `<iframe>` (`sandbox="allow-scripts allow-modals allow-forms"`) displaying the project's HTML, CSS, and transpiled JS/TS.
* Support:
  * Manual Refresh button.
  * Auto-Refresh on edit (debounced, toggleable).
  * Console forwarding from the preview iframe to the integrated Console panel (optional/documented).
  * Clear indicator when no `.html` file exists in the project (offering a one-tap option to create `index.html` or render a default preview shell).

4.7 Bottom Dock Behavior

The bottom dock hosts `Console`, `Problems`, `Statements`, `Debugger`, and `Timeline` as switchable tabs.

It must:

* Be independently collapsible.
* Retain a visible title/tab bar when collapsed.
* Show an error badge/indicator on the `Console` or `Problems` tab when errors exist.
* Support vertical resizing via a draggable divider (touch and mouse friendly).
* Persist its height and expanded/collapsed state.

⸻

5. APPLICATION MENUS & COMMANDS

Implement a centralized command/action registry so that mobile action menus, desktop menu bars, toolbars, and keyboard shortcuts all invoke the same application commands.

All menu items must perform real actions.

File

* New Project
* New File
* New Folder
* Open File
* Import Files
* Save
* Export File
* Export Project (ZIP)
* Userscript Editor / Export Userscript

Edit

* Undo
* Redo
* Find
* Replace
* Select All
* Format Document

View

* Toggle Explorer
* Toggle Preview Panel
* Toggle Bottom Dock (Console / Problems / Statements / Debugger / Timeline)
* Toggle Quick-Symbol Toolbar
* Application Settings

Debug / Run

* Run
* Stop
* Analyze Code
* Record & Trace (Debugger)
* Step Forward
* Step Backward
* Step Over
* Step Into
* Step Out
* Toggle Breakpoint

Help

* Keyboard Shortcuts
* About JSPro

On mobile viewports, consolidate desktop menus into a clean, touch-friendly top action bar and slide-over menu drawer.

⸻

6. CODEMIRROR 6 CODE EDITOR

Use CodeMirror 6 as the primary code editing component.

The editor must support JavaScript, TypeScript, JSX, TSX, JSON, HTML, and CSS.

Required Features

* Syntax highlighting via official `@codemirror/lang-*` packages.
* Touch-friendly text selection, scrolling, and virtual keyboard handling.
* Minimum `16px` font size on mobile to prevent iOS Safari zoom.
* Line numbers and active-line highlighting.
* Code folding.
* Automatic indentation, bracket matching, and auto-closing brackets/quotes.
* Find and replace (`@codemirror/search`).
* Multiple editor tabs with unsaved change indicators (`*`).
* Inline diagnostic underlines, gutter markers, and tap-to-view diagnostic tooltips (`@codemirror/lint`).
* Breakpoint gutter markers (tap gutter to toggle breakpoint).
* Configurable font size (enforcing >= 16px floor on mobile or warning if lowered), font family, tab size, and line wrapping.
* Undo and redo history preserved per open file tab.

Editor State & Tabs

Each open file must maintain its own `EditorState` (or preserved state snapshot) so that switching tabs preserves document content, cursor position, scroll position, and undo/redo history.

When a diagnostic, statement, or debugger frame is selected from another panel:

1. Activate the relevant file tab.
2. Scroll the target line/range into view.
3. Move the cursor to the target position.
4. Highlight the relevant source range.

⸻

7. FILE AND PROJECT MANAGEMENT

JSPro must support multiple projects, each containing multiple files and folders.

Supported File Extensions

* `.js`, `.mjs`, `.cjs` (Executable JS)
* `.ts`, `.tsx`, `.jsx` (Transpiled & Executable TS/JSX)
* `.html`, `.css` (Editable assets rendered in the Right-Side Preview Panel)
* `.json` (Editable data/config files)

File Explorer Features

* Create files and folders.
* Rename and delete files/folders (with confirmation dialogs for destructive actions).
* Touch-friendly action menus (avoid relying exclusively on right-click).
* Import local files (single or multiple).
* Export individual files and entire projects as ZIP archives.
* Active file highlighting and unsaved change tracking.
* Debounced autosave to IndexedDB.
* Project restoration after browser refresh.

Do not silently discard unsaved changes.

Persistence

IndexedDB must be the primary persistence mechanism. Persist projects, metadata, folder structure, file contents, relevant editor state, Diagnostic Timeline events, and project settings. Provide meaningful error handling for failed persistence operations.

Preserve source code exactly during ordinary import and export. Do not silently reformat source code during export.

⸻

8. JAVASCRIPT AND TYPESCRIPT EXECUTION

Implement execution through a dedicated `ExecutionService` using a Web Worker (`type: "module"`).

Transpilation & Multi-File Module Resolution

1. Before execution, transpile TypeScript/JSX/TSX files to JavaScript using `ts.transpileModule` (running in the worker or diagnostics worker).
2. Resolve relative `import` statements (`./utils.ts`, `../helpers.js`) across virtual project files in IndexedDB by rewriting relative specifiers to `Blob` URLs (`text/javascript`) and revoking those Blob URLs after execution completes or is terminated.
3. Document limitations (e.g., bare npm package specifiers without a CDN/import map are not supported offline).

Required Capabilities

* Run the active file (or configured entry file).
* Capture console output (`log`, `info`, `warn`, `error`, `debug`, `table`, `group`, `groupEnd`, `time`, `timeEnd`).
* Capture runtime exceptions and unhandled promise rejections.
* Track execution duration and explicit lifecycle states (`Idle`, `Starting`, `Running`, `Stopping`, `Completed`, `Failed`).
* Stop execution by terminating the worker and cleaning up Blob URLs.
* Support repeated execution with clean state isolation.
* Represent complex objects/arrays as structured serializable data for expandable inspection in the Console.

Execution Security

A Web Worker is not a complete security sandbox. Do not describe worker execution as fully safe. Document limitations regarding browser APIs in workers, infinite loops, memory exhaustion, and network access.

⸻

9. STATIC CODE ANALYSIS AND DIAGNOSTICS

Use the TypeScript Compiler API and AST parsing running inside a **dedicated Diagnostics Web Worker** so analysis never blocks the main UI thread.

Do not use regular expressions as the primary method of JavaScript/TypeScript syntax analysis.

9.1 Syntax & Semantic Diagnostics

* Detect syntax errors (missing/unexpected braces, parentheses, brackets, unterminated strings/templates, invalid declarations/imports/exports) with exact line and column locations.
* Detect semantic and heuristic issues (undefined variables, unused variables, unreachable code, suspicious empty blocks) where supported.
* Clearly distinguish compiler/parser diagnostics from heuristic warnings.

9.2 Diagnostic Classification

Use three primary severities: `error`, `warning`, `information`.

```ts
interface Diagnostic {
    id: string;
    fileId: string;
    code?: string;
    category: "error" | "warning" | "information";
    message: string;
    source: "parser" | "compiler" | "semantic" | "heuristic";
    startOffset?: number;
    endOffset?: number;
    startLine?: number;
    startColumn?: number;
    endLine?: number;
    endColumn?: number;
    fingerprint: string;
}
```

9.3 Problems Panel

Located in the Bottom Dock (`Problems` tab). Display severity, message, file, line, column, and source. Support filtering by severity, grouping by file, and tapping/clicking a problem to navigate directly to the source in CodeMirror.

⸻

10. AST-BASED STATEMENT ANALYSIS

Statement analysis must run in the Diagnostics Web Worker using the complete TypeScript AST. Do not treat each physical line as a single statement.

Required Features

* Extract statements from the AST with exact start/end line and column ranges.
* Display the statement list in the dedicated **`Statements`** tab of the Bottom Dock.
* Provide touch-friendly controls: First, Previous, Next, Last, and tap-to-select.
* Highlight the active statement range in CodeMirror.
* Display associated diagnostics and classification status:
  * `Parsed Successfully`
  * `Contains Syntax Error`
  * `Contains Warning`
  * `Cannot Confidently Classify`

Do not claim that successful parsing proves runtime correctness.

⸻

11. RECORD-AND-REPLAY RUNTIME DEBUGGER

Because GitHub Pages does not support custom `COOP`/`COEP` HTTP headers required for `SharedArrayBuffer` / `Atomics.wait()`, do **not** attempt synchronous worker pausing.

Instead, implement a **Record-and-Replay Execution Tracer** using AST instrumentation:

1. Instrument the user's transpiled code in the worker to record execution trace frames (file, line, column, call stack frames, and serializable local variable snapshots) at statement boundaries and function entry/exit.
2. Enforce a configurable maximum step/loop limit (e.g., 10,000 steps) to safely halt infinite loops.
3. Run the instrumented code to completion (or until an exception/step cap) and return the recorded trace to the `DebuggerService`.
4. Allow the user to inspect and scrub through the trace interactively in the Bottom Dock (`Debugger` tab).

Required Debugger Controls

* Record & Run Trace
* Stop
* Step Forward / Step Backward
* Step Over / Step Into / Step Out (navigating the recorded call-depth frames)
* Jump to Next/Previous Breakpoint
* Toggle Breakpoint (via CodeMirror gutter or Debugger panel)

Debugger Information

Display only real data captured from the trace:

* Current trace step index and source location (highlighted in CodeMirror).
* Active breakpoints.
* Call stack for the current step.
* Captured local variable snapshots.
* Runtime exception details if execution threw.

Clearly document limitations (e.g., non-serializable values like DOM nodes/functions are summarized, async timing/generators/closures may have instrumentation overhead or partial scope capture). Never fabricate call stacks or variable values.

⸻

12. DIAGNOSTICS TIMELINE

Located in the Bottom Dock (`Timeline` tab). Records how project diagnostics evolve over time as the user edits code.

* **Events:** `created`, `changed`, `resolved`, `reintroduced`, `severity-changed`, `location-changed`, `analysis-completed`.
* **Fingerprinting:** Combine category, code, file identity, relevant source context, and approximate location (do not rely solely on line numbers).
* **Debouncing & Deduplication:** Debounce analysis so keystrokes do not flood the timeline; record only meaningful state transitions.
* **Features:** Filter by severity, event type, file, or time; tap to navigate to source (noting if the historical location has shifted); clear timeline; toggle automatic recording; persist events with the project in IndexedDB.

```ts
interface DiagnosticTimelineEvent {
    id: string;
    projectId: string;
    fileId: string;
    diagnosticFingerprint: string;
    eventType:
        | "created"
        | "changed"
        | "resolved"
        | "reintroduced"
        | "severity-changed"
        | "location-changed"
        | "analysis-completed";
    timestamp: number;
    previousDiagnostic?: Diagnostic;
    currentDiagnostic?: Diagnostic;
    message: string;
}
```

⸻

13. USERSCRIPT DEVELOPMENT

Accessible from the top action bar / main menu as a dedicated modal or slide-over view (`UserscriptEditor`).

Intended for Tampermonkey and Violentmonkey compatibility.

13.1 Metadata Support

Support parsing, editing, previewing, and preserving:
`@name`, `@namespace`, `@version`, `@description`, `@match`, `@include`, `@exclude`, `@grant`, `@run-at`, `@require`, `@resource` (supporting multiple entries where appropriate, and preserving unknown directives without silently discarding them).

13.2 Export & Source Preservation

Actions: Export JavaScript, Export Userscript (`.user.js`), Open Userscript in New Tab, Export Project as ZIP, Copy Source, Export Without Metadata.

Source preservation is critical:
* Preserve exact JavaScript source, newlines, comments, and formatting.
* Do not beautify, minify, or wrap in HTML/`<script>` tags.
* For **Open in New Tab**, create a `Blob([userscriptSource], { type: "text/javascript;charset=utf-8" })`, open via user-initiated `window.open(url, "_blank")`, handle popup blockers gracefully, and clean up Blob URLs without premature revocation.

⸻

14. SETTINGS

Provide a centralized, persisted Settings modal/drawer. Do not expose settings that have no implemented effect.

Appearance & Mobile Ergonomics

* Theme (Dark Graphite default).
* Editor font size (minimum `16px` enforced on mobile viewports to prevent iOS zoom).
* Editor font family.
* Tab size & line wrapping.
* Quick-Symbol Toolbar visibility (Auto on touch / Always On / Always Off).
* **Block Pinch-to-Zoom (`gesturestart` lock):** Toggle ON/OFF (ON by default).

Layout

* Explorer expanded/collapsed & width.
* Preview Panel expanded/collapsed, width, and Auto-Refresh toggle.
* Bottom Dock expanded/collapsed & height.

Persistence & Diagnostics

* Autosave enabled/disabled & debounce interval.
* Diagnostic debounce interval.
* Automatic timeline recording toggle.

Execution & Debugger

* Preserve console output between runs toggle.
* Debugger trace step limit.

⸻

15. APPLICATION ARCHITECTURE

Separate UI components, application state, persistence, workers, parsing, diagnostics, execution, debugging, preview, and export functionality. Business logic must not be embedded in React components.

Suggested Repository Structure:

jspro/
+-- .claude/
|   +-- agents/
|       +-- frontend-editor-developer.md
|       +-- diagnostics-engineer.md
|       +-- execution-debugger-engineer.md
|       +-- testing-deployment-engineer.md
|       +-- quick-fix-engineer.md
+-- .github/
|   +-- workflows/
|       +-- deploy.yml
+-- src/
|   +-- app/ (App.tsx, AppLayout.tsx, appStore.ts, commands.ts)
|   +-- components/
|   |   +-- TopBar/
|   |   +-- FileExplorer/
|   |   +-- Editor/ (CodeMirrorEditor, EditorTabs, QuickSymbolToolbar)
|   |   +-- PreviewPanel/
|   |   +-- BottomDock/ (Console, Problems, Statements, Debugger, Timeline)
|   |   +-- UserscriptEditor/
|   |   +-- Settings/
|   |   +-- Dialogs/
|   |   +-- StatusBar/
|   +-- services/
|   |   +-- execution/ (ExecutionService, execution.worker.ts, moduleResolver, consoleBridge)
|   |   +-- diagnostics/ (DiagnosticService, diagnostics.worker.ts, ASTAnalyzer, StatementAnalyzer, DiagnosticFingerprint)
|   |   +-- debugger/ (DebuggerService, BreakpointManager, InstrumentationService, TracePlayer)
|   |   +-- preview/ (PreviewService)
|   |   +-- timeline/ (DiagnosticTimelineService)
|   |   +-- files/ (FileService, ProjectService, IndexedDBService)
|   |   +-- export/ (JavaScriptExporter, UserscriptExporter, ProjectExporter)
|   +-- hooks/ (useVisualViewport, useGestureLock, etc.)
|   +-- types/
|   +-- utils/
|   +-- styles/
|   +-- main.tsx
+-- tests/ (unit/, integration/, e2e/)
+-- CLAUDE.md
+-- PROMPT.md
+-- ROADMAP.md
+-- README.md

⸻

16. CLAUDE CODE MULTI-AGENT DEVELOPMENT MODEL

Use Claude Code's native subagent functionality with native model aliases (`opus`, `sonnet`, `haiku`). Do not hardcode specific dated/versioned model IDs that may break across environment updates.

16.1 Model Hierarchy

* **`opus` (Primary Orchestrator):** Architecture, project planning, delegation, integration review, conflict resolution, and final quality verification. Sole architectural authority.
* **`sonnet` (Primary Engineering):** Substantive feature implementation, React/CodeMirror UI, Web Workers, TypeScript AST/diagnostics, execution, record-and-replay debugger, preview, and test suites.
* **`haiku` (Fast Maintenance):** Quick bug fixes, direct edits, CSS/style tweaks, missing imports, mechanical multi-file renames, and small documentation updates. Must escalate if complexity or risk exceeds scope.

16.2 Model Selection Rules

| Classification | Model Alias |
| :--- | :--- |
| `QUICK_FIX`, `DIRECT_EDIT`, `SMALL_SCRIPT`, `REPETITIVE_CHANGE` | `haiku` |
| `FEATURE_IMPLEMENTATION`, `COMPLEX_ENGINEERING` | `sonnet` |
| `ARCHITECTURAL_DECISION`, `INTEGRATION_REVIEW` | `opus` |

16.3 Consolidated Subagents (`.claude/agents/`)

Create 5 focused subagents using supported native frontmatter:

1. `frontend-editor-developer.md` (`model: sonnet`): Mobile-first layout, anti-zoom hooks, CodeMirror 6 integration, Quick-Symbol Toolbar, Preview Panel UI, Bottom Dock UI, Userscript Editor UI, and Settings UI.
2. `diagnostics-engineer.md` (`model: sonnet`): Diagnostics Web Worker, TypeScript Compiler API, syntax/semantic diagnostics, AST statement analysis, fingerprinting, and Diagnostics Timeline service.
3. `execution-debugger-engineer.md` (`model: sonnet`): Execution Web Worker, `ts.transpileModule`, Blob URL module resolution, console interception, PreviewService bundling, and Record-and-Replay AST instrumentation/tracing.
4. `testing-deployment-engineer.md` (`model: sonnet`): Vitest, React Testing Library, Playwright (Desktop + Mobile iOS/Android emulation), Vite config, and GitHub Actions/Pages deployment.
5. `quick-fix-engineer.md` (`model: haiku`): Low-risk fixes, CSS/touch-target adjustments, mechanical updates, and minor doc fixes.

Every delegated task must specify Task ID, classification, model alias, objective, allowed/restricted files, acceptance criteria, and required tests. Opus must verify all `haiku` changes before integration.

⸻

17. REPOSITORY DOCUMENTATION

Before implementation, inspect the repository and preserve any existing unrelated work.

* **`CLAUDE.md`:** Primary Claude Code project instruction file (stack, architecture, mobile-first/anti-zoom rules, model hierarchy, agent roles, testing, and definition of done).
* **`PROMPT.md`:** Do **not** regenerate this prompt verbatim from memory. Assume `PROMPT.md` is provided in the repository root and read it directly as the source of truth.
* **`ROADMAP.md`:** Phased task breakdown with Task ID, dependencies, agent, model alias, acceptance criteria, required tests, and status (`[ ]`, `[~]`, `[x]`, `[!]`, `[?]`). Update after every completed task.
* **`README.md`:** Overview, features, mobile-first notes, setup/build/test commands, GitHub Pages deployment, and known limitations.

⸻

18. TESTING STRATEGY

Testing is mandatory using Vitest (unit), React Testing Library (component/integration), and Playwright (E2E).

18.1 Core Functional Suites

* **File Management & Persistence:** CRUD, confirmation dialogs, IndexedDB persistence/restoration, autosave debounce, import/export, ZIP export.
* **CodeMirror 6 Editor:** Multi-tab state preservation, syntax highlighting, diagnostic markers, breakpoint gutter, Quick-Symbol Toolbar insertion.
* **Execution & Preview:** TS/JSX transpilation, Blob URL relative imports, console interception, worker termination, right-side Preview Panel rendering and refresh.
* **Diagnostics, Statements & Timeline:** Worker-based syntax/semantic diagnostics, AST statement navigation, fingerprint stability, timeline event recording/filtering/persistence.
* **Record-and-Replay Debugger:** AST instrumentation, step cap enforcement, Step Forward/Backward, breakpoint jumping, call stack and variable snapshots.
* **Userscript:** Metadata parsing/editing, unknown directive preservation, exact source preservation, Blob MIME type, `.user.js` download.

18.2 Mobile Playwright E2E Coverage (Mandatory)

Configure Playwright with both Desktop and Mobile device profiles (e.g., iPhone / WebKit and Pixel / Chromium) to verify:

* All `<input>`, `<textarea>`, `<select>`, and editor surfaces compute to `>= 16px` font size on mobile.
* `viewport` meta tag and `touch-action: manipulation` are active.
* `gesturestart` lock setting toggles properly.
* `100dvh` layout prevents outer page scrolling and keeps the Quick-Symbol Toolbar accessible.
* Slide-over Explorer, Right-Side Preview Panel, and Collapsible Bottom Dock open, close, and persist state cleanly on mobile viewports.
* Interactive controls meet `44x44px` minimum touch target guidelines.

Never claim tests passed unless they were actually executed.

⸻

19. GITHUB PAGES DEPLOYMENT

Configure Vite static builds with the appropriate `base` path for GitHub Pages and create `.github/workflows/deploy.yml` to run:
1. Checkout & Node setup.
2. Install dependencies.
3. TypeScript type-check (`tsc --noEmit`).
4. Unit, integration, and Playwright tests.
5. Production build (`vite build`).
6. Deploy static output to GitHub Pages (only if all checks pass).

Verify asset paths, worker bundling, direct page loads, and browser refreshes on static hosting.

⸻

20. DEVELOPMENT PHASES

* **Phase 1 - Repository Inspection & Foundation:** Inspect repo, create `CLAUDE.md`, `ROADMAP.md`, `README.md`, `.claude/agents/*`, define shared types/interfaces, configure Vite/TypeScript/Vitest/Playwright, and set up anti-zoom meta/CSS foundation.
* **Phase 2 - Mobile-First Shell & Settings:** Responsive `100dvh` layout, TopBar, slide-over Explorer, Collapsible Right-Side Preview Panel shell, Collapsible Bottom Dock shell, Settings modal (including `gesturestart` toggle), and layout persistence.
* **Phase 3 - CodeMirror 6 & File Management:** CodeMirror 6 editor, tabs with preserved state, Quick-Symbol Toolbar, File Explorer CRUD, IndexedDB persistence, autosave, and import/export.
* **Phase 4 - Execution, Preview & Diagnostics:** Execution Web Worker (`ts.transpileModule` + Blob URL imports), Console interception, live sandboxed Preview Panel, Diagnostics Web Worker (TypeScript Compiler API), Problems tab, and Statements tab.
* **Phase 5 - Record-and-Replay Debugger & Timeline:** AST instrumentation, step-capped execution tracing, Debugger tab (Step Forward/Backward, Call Stack, Variables, Breakpoints), Diagnostic Fingerprinting, and Timeline tab with persistence.
* **Phase 6 - Userscript Development:** Userscript metadata parser/editor, preview, exact source preservation, `.user.js` download, Open in New Tab (Blob), and ZIP export.
* **Phase 7 - Integration & Mobile Polish:** Wire centralized commands, audit `16px` inputs and `44x44px` touch targets, refine accessibility/performance, and verify all panels work together.
* **Phase 8 - Final Verification & Deployment:** Full type-check, Vitest + Playwright (Desktop & Mobile) runs, production build, GitHub Pages deployment verification, and final report.

⸻

21. CODING AND IMPLEMENTATION RULES

1. Use strict TypeScript; avoid unnecessary `any`.
2. Keep business logic in independently testable services, outside React components.
3. Never block the main UI thread with TypeScript AST parsing or user code execution.
4. Enforce `>= 16px` font size on all mobile inputs/editors and `44x44px` touch targets.
5. Do not implement fake UI controls or fabricate debugger/runtime data.
6. Preserve user source code verbatim during ordinary export.
7. Clean up Web Workers, event listeners, and Blob URLs.
8. Confirm destructive operations and handle IndexedDB errors gracefully.
9. Keep `ROADMAP.md` and `README.md` synchronized with actual implementation.

⸻

22. DEFINITION OF DONE

A feature is complete only when its implementation, UI wiring, persistence, error handling, tests (passing), and documentation/roadmap updates are all verified.

⸻

23. FINAL REPORT REQUIREMENTS

At the end of each milestone and at project completion, provide a concise report covering: completed tasks, modified files, agents/models used, executed tests and results, build/deployment status, known limitations, and remaining roadmap items. Never report unverified work as passing.

⸻

24. INITIAL INSTRUCTIONS TO CLAUDE CODE

You are the primary development orchestrator (`opus`) for JSPro. Follow the model hierarchy (`opus` for architecture/orchestration/review, `sonnet` for engineering, `haiku` for low-risk fixes) using native Claude Code subagents.

First Session (Planning Only — Do Not Write Application Code Yet)

1. Inspect the repository, Git status, existing files, and dependencies.
2. Read `PROMPT.md` if present.
3. Identify any conflicts with existing code and preserve unrelated work.
4. Create `CLAUDE.md`, `.claude/agents/*` (the 5 consolidated subagents), and the initial `ROADMAP.md`.
5. Present the proposed architecture, worker/module boundaries, and Phase 1–8 implementation plan.

**STOP GATE:** After presenting the architecture and `ROADMAP.md`, **STOP and wait for explicit user approval** before scaffolding or writing application code.