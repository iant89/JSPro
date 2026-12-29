# JSPro Architecture

Status: **approved 2026-12-04**. Requirements come from `PROMPT.md`; this document records how they will be met and the decisions that refine it.

## 1. Runtime contexts

```
┌──────────────────────────── Main thread ────────────────────────────┐
│ React UI (components, hooks)                                        │
│   │ selectors            ▲ store updates                            │
│   ▼                      │                                          │
│ AppStore (typed, useSyncExternalStore)  ◄──  CommandRegistry        │
│   ▲                                           ▲ menus/toolbar/keys  │
│   │                                                                 │
│ Services: ProjectService · FileService · IndexedDBService            │
│           DiagnosticService · DiagnosticTimelineService             │
│           ExecutionService · DebuggerService · BreakpointManager    │
│           PreviewService · Exporters · SettingsService              │
└─────┬─────────────────────────┬─────────────────────────┬───────────┘
      │ compiler protocol       │ execution protocol      │ preview protocol
      ▼                         ▼                         ▼
┌──────────────────┐   ┌───────────────────────┐   ┌──────────────────────┐
│ Compiler worker  │   │ Execution worker      │   │ Preview iframe       │
│ long-lived       │   │ one per run, killed   │   │ sandbox=allow-scripts│
│ owns `typescript`│   │ on Stop / completion  │   │ allow-modals         │
│ • diagnostics    │   │ • builds Blob module  │   │ allow-forms          │
│ • statements     │   │   graph from JS       │   │ • srcdoc document    │
│ • transpile      │   │ • console bridge      │   │ • console bridge     │
│ • instrument     │   │ • error capture       │   │   (postMessage)      │
└──────────────────┘   └───────────────────────┘   └──────────────────────┘
```

### Refinement: one TypeScript-owning worker

`PROMPT.md` allows transpilation "in the worker or diagnostics worker". The plan puts **all TypeScript work in a single long-lived Compiler worker** (diagnostics, statements, `transpileModule`, and debugger instrumentation). The Execution worker receives plain JavaScript only.

Why: `typescript` is several MB. Loading it once keeps cold runs fast, keeps the execution worker cheap to create and destroy on every Run/Stop, and means terminating a runaway script never costs a TS reload. The Compiler worker is still off the main thread, so the UI never blocks.

**Settings sidebar and themes (P6E-01 to P6E-04).** Settings is `SettingsDialog` in `src/components/Settings/`. A section registry (`sections/registry.ts`) lists the seven sections, and `controls.tsx` holds the shared controls. The UI state is `ui.settingsSection`, with `uiActions.openSettings(section?)` and `setSettingsSection`. `vault.manage` opens the Security section. The wide layout is a modal with a vertical tablist, and the phone layout is a list with a detail view and Back. `useDialogFocus` is shared with the drawers. Themes are per-theme CSS files in `src/styles/themes/` (`[data-theme="<id>"]`), selected by `ThemeService` in `src/services/theme/`. `AppSettings.theme` is a `ThemePreference`, either a theme id or `"system"`. A new theme needs its `THEMES` entry, its CSS file and import, and an entry in the `index.html` boot allow-list and splash palette. `themeContrast.test.ts` and `themeBoot.test.ts` gate it.

**Command coverage and navigation (P7-01, P7-04).** A `dialogs` store slice holds `openFile` and `shortcuts`, and `LookupDialogsMount` is a lazy mount. `Command.blockedInDialogs` stops shortcuts that should not fire while a dialog is open. `src/services/quickOpen.ts` and `src/app/shortcutList.ts` back Open File and the shortcut list. `useRovingFocus` gives arrow keys to choice groups, the New Project templates, editor tabs and the theme picker. Problems, statements, timeline and debugger go-to share one reveal step. It shows a toast when the file or line is missing, and it closes or half-opens the phone dock as needed. No new dependencies.

**Vault startup and UI (P6C-04, P6C-07).** `startVault.ts` builds the `VaultClient` over the persistence store at startup and only loads existing state. The Vault worker and `hash-wasm` load lazily on the first create or unlock, outside the entry chunk. The vault UI in `src/components/Vault/` is lazy too, and Settings loads its section only when Settings opens. `AppServices.vault` and `CommandContext.vault` give commands and components access to the client. The `vault` slice has a `dialog` field. `Commit & Push` (`git.commitPush`, enabled for GitHub-sourced projects while online) opens a lazy `CommitPushDialog` in `src/components/Git/`, mounted by `CommitPushMount` in `AppLayout` and driven by `git.pushDialogOpen`.

**Vault worker (P6C-03).** A fourth context: a long-lived module worker with no `typescript`. It owns every vault key and decryption, performs authenticated GitHub requests itself, and is terminated on lock, which drops its keys. The worker never touches IndexedDB. It receives ciphertext in `init` and returns a full image after each change; `VaultClient` saves that image before reporting success, and locks if the save fails (fail closed). Tokens never reach the main thread, the store or React. The typed protocol lives in `src/types/protocol/vault.ts`.

## 2. Module boundaries

| Module | Owns | Must not |
| :--- | :--- | :--- |
| `src/app/` | `App`, `AppLayout`, `appStore`, `commands` registry, keybindings | contain feature logic |
| `src/services/vault/` (`vaultEngine.ts`, `VaultClient.ts`, `vault.worker.ts`, `kdf.ts`, `vaultCrypto.ts`) | Argon2id key derivation (`hash-wasm`), wrapped master key, credential containers and manifest, the worker and its client | render UI, or expose a plaintext token to the main thread |
| `src/services/github/push/` (P6C-05) | commit-through-the-API push: `gitBlobSha`, `detectChanges`, `pushChanges` (no force push; a moved branch goes to a new-branch path). The baseline is `Project.source.files`, the blob-SHA manifest written at import. `GitHubClient` now has write methods; `updateBranch` and `createBranch` cannot be cancelled once sent | run `git`, or force a ref update |
| `src/components/*` | rendering, local UI state (open menus, drag state) | call `indexedDB`, `postMessage` to workers, or `typescript` |
| `src/services/files/` | projects, folders, files, autosave, IndexedDB schema/migrations | know about React |
| `src/services/diagnostics/` | `DiagnosticService` (main-thread client), `compiler.worker.ts`, `ASTAnalyzer`, `StatementAnalyzer`, `DiagnosticFingerprint` | run TS on the main thread |
| `src/services/timeline/` | diffing diagnostic snapshots into timeline events, persistence | parse code |
| `src/services/execution/` | `ExecutionService`, `execution.worker.ts`, `moduleResolver`, `consoleBridge`, value serializer | import `typescript` |
| `src/services/debugger/` | `DebuggerService`, `BreakpointManager`, `InstrumentationService` (worker-side transformer), `TracePlayer` | invent frames or values |
| `src/services/preview/` | building the preview `srcdoc`, refresh/debounce, console forwarding | share origin with the app |
| `src/services/import/` | `ImportService` (strict UTF-8 decode, keeps BOM and line endings), `pickFiles` | reformat or normalize source |
| `src/services/export/` | `JavaScriptExporter`, `UserscriptExporter` (+ metadata parser), `ProjectExporter` (JSZip) | reformat source |
| `src/services/templates/` | file and project template catalog (pure data + functions) | import React or touch storage |
| `src/services/github/` | GitHub REST client, repo input parsing, import planning and download, `importRepository`, and `vaultFetch.ts` (saved-token fetch through the vault; `DownloadOptions.authenticated`) | store or log a token; call anything but api.github.com and raw.githubusercontent.com |
| `src/components/Git/` (P6C-07) | lazy Commit & Push dialog and its mount; pure model in `pushModel.ts` | call GitHub directly; hold a token in component state beyond the dialog |
| `src/hooks/` | `useVisualViewport`, `useGestureLock`, `useMediaQuery`, `useStoreSelector` | hold business rules |
| `src/types/` | domain types (`Project`, `FileNode`, `Diagnostic`, `TraceFrame`, …) and `protocol/*` message unions | import runtime code |

Dependency direction: `components → app (store, commands) → services → types`. Services never import components. Workers import only `types` and their own module's pure helpers.

## 3. State

- **AppStore**: one typed store split into slices (`storage`, `explorer`, `workspace`, `projects`, `projectDialogs`, `notifications`, `layout`, `settings`, `execution`, `console`, `diagnostics`, `statements`, `preview`, `debugger`, `timeline`, `userscript`, `vault`, `git`, `ui` and `dialogs`). Editor state is not a slice: it lives in the `EditorStateCache` below. Exposed through `useStoreSelector(selector)`; updates go through slice actions, which services call.
- **Editor state**: one CodeMirror `EditorState` per open tab, held in an `EditorStateCache` outside React (keyed by file ID). Switching tabs swaps state on a single `EditorView`, preserving content, selection, scroll and history.
- **Layout, settings and session**: persisted in IndexedDB (`settings` store, keys `app`, `layout` and `session`). `localStorage` is read once to migrate older values. Startup waits at most about 1 second for them, then renders with legacy or default values.

## 4. Persistence (IndexedDB `jspro`, v2)

| Store | Key | Notes |
| :--- | :--- | :--- |
| `projects` | `id` | name, entry file, timestamps, project settings |
| `files` | `id`, index `projectId` | path, kind (`file`/`folder`), content, parentId |
| `editorState` | `fileId` | selection, scroll (history is session-only) |
| `timeline` | `id`, index `projectId,timestamp` | `DiagnosticTimelineEvent` |
| `breakpoints` | `fileId` | line list |
| `settings` | `"app"`, `"layout"`, `"session"` | app-wide settings, layout, and the restored session (active project, open tabs, active file, cursor and scroll; undo history is not restored) |

**Autosave and the persistence seam**: autosave is debounced on each edit, using the `autosaveEnabled` and `autosaveDebounceMs` settings, both exposed in the Settings drawer (an Autosave switch and a delay of 500 ms, 800 ms default, 1 s, 2 s or 5 s). Save-on-hide and the `beforeunload` guard stay independent of it. `PersistenceStore` is the interface that `IndexedDBService` implements. `FailoverStore` wraps it and switches to `MemoryStore` (`persistent=false`) only when `open()` reports `unavailable`, decided once at startup. It never switches mid-session, so quota and abort errors stay visible. `workspaceServices` exposes `ws.db` as the `FailoverStore`, and the store slice `storage.mode` drives `StorageBanner`. In memory mode the `beforeunload` guard fires once the user has changed anything.

All writes go through `IndexedDBService`. Failures reject with a typed `IndexedDBError` (`quota-exceeded`, `blocked`, `unavailable`, `version-mismatch`, `aborted`, `unknown`) and are also reported once through `onError`, which the app wires to a toast/notification slice; callers should not show their own toast for the same error, and fire-and-forget callers (autosave) must still catch. Autosave is debounced per file; dirty state is tracked separately from saved state so nothing is silently dropped.

**FileService (`src/services/files/`)** keeps a synchronous in-memory cache in front of IndexedDB and implements the editor's `DocumentSource`, so editor reads never wait on IndexedDB. Edits mark files dirty; `save`/`saveDirty` persist them. Edits also persist on save, rename, project switch, or when the page is hidden or closed, and a `beforeunload` warning appears while edits are unsaved (see autosave below). Save is `file.save` (Ctrl/⌘+S). Delete operations (file, folder, project) go through a `ConfirmationGate`; with no handler registered they are declined, and `ConfirmHost` registers the handler and renders the shared `ConfirmDialog`. **Tabs and the unsaved-change guard**: `TabService` owns open and active tabs; dirty state comes from `FileService` (`dirtyIds`), and tabs only display it. `file.save` (Ctrl/⌘+S) is the only user-facing save command. Closing a dirty tab goes through `ChoiceGate`/`ChoiceHost`, which offers Save, Don't save or Cancel in the shared `ConfirmDialog`; `FileService.revert` discards edits. Tab commands are `editor.openFile`, `editor.activateTab`, `editor.closeTab`, `editor.closeActiveTab` (Alt+W), `editor.nextTab` and `editor.previousTab`. The P3-03 open-all seed is gone.

**Import and export**: `src/services/import/` decodes files as strict UTF-8 and keeps the BOM and line endings. Unsupported extensions and non-UTF-8 files are skipped with a warning. Name clashes get a numeric suffix such as `a (2).js` and never overwrite. The editor keeps each file's own line separator (`EditorState.lineSeparator` from `detectLineSeparator`, written back with `sliceDoc()`), so editing never rewrites CRLF or CR files. `ProjectExporter` (JSZip, in `src/services/export/`) writes files at the ZIP root with no wrapper folder. Command ids are `file.importFiles`, `file.exportFile` and `file.exportProjectZip`, wired in `src/app/transferCommands.ts`.

**GitHub import (Phase 6B)**: `project.importGitHub` creates a new project from a repository. The app calls api.github.com (CORS-enabled) for the repo, ref and recursive tree, then downloads files pinned to the commit SHA from raw.githubusercontent.com, or through the blobs API when a token is given. Files follow the local import rules (supported extensions, strict UTF-8, exact bytes). Tokens are session only and never stored. `Project.source` records owner, repo, ref, commit and path; it is optional, so the schema stays at v1.

**Built-in test suite**: `src/services/templates/testSuite.ts` lazily loads the files in `src/services/templates/testSuite/*.txt` through `?raw`. The command `help.loadTestSuite` (Help menu, `src/app/projectCommands.ts`) calls `loadTestSuite`, which always creates a new project named by `suggestProjectName`.

**Projects and templates (Phase 6B)**: the projects slice state key is `projectDialogs`. The template catalog is in `src/services/templates/` (`types.ts`, `fileTemplates.ts`, `projectTemplates.ts`, `index.ts`), and `ProjectService.DEFAULT_STARTER_FILES` is now `STARTER_TEMPLATE.files()`. `ProjectService.create(name, { source })` and `discard(id)` exist, where `discard` silently rolls back a just-created project. `src/services/github/` exposes `parseRepoInput`, `resolveTarget`, `planImport`, `downloadPlan` and `importRepository`. `GitHubError` has kind `empty` for repositories with no importable files. The caps are 300 files, 1 MB each and 20 MB in total. Tokens are session only (D-D).

**Saved-token import (P6C-06)**: the import dialog's "Use saved token" path calls `vaultBackedFetch` in `src/services/github/vaultFetch.ts`, which goes through `VaultClient.fetchFor`. The blobs API receives an authenticated download, so the token never reaches the main thread. The session-only path is unchanged.

**Pinch zoom and full-width landscape (PRs 130, 131)**: `useGestureLock(enabled)` blocks pinch by cancelling `gesturestart` and keeping the locked viewport meta from `index.html`. While "Block Pinch-to-Zoom" is off it switches the meta to `maximum-scale=5.0, user-scalable=yes` and sets `data-pinch-zoom="allowed"` on `<html>`, so `global.css` lifts the pan-only `touch-action` limits that also stop pinch; double-tap zoom stays off through `touch-action: manipulation`. Turning the setting back on, or unmounting, restores everything. The `fullWidthLandscape` setting (default false, Settings > Appearance) lets a rotated phone use the full width instead of leaving the safe-area gaps beside the notch. Fold All and Unfold All are the commands `edit.foldAll` and `edit.unfoldAll`, in Edit > Folding and the editor context menu.

**Diagnostic gutter markers (PR 125)**: `src/components/Editor/diagnosticMarkers.ts` draws the Problems gutter by hand with `@codemirror/view` (`gutter`, `GutterMarker`) and does not use `@codemirror/lint`, which JSPro does not depend on. `gutterMarkersFor` puts one marker on each line that has a problem, using the most severe category on that line, and the marker shapes differ so colour is not the only cue.

**Hidden warnings (D-H amendment, PR 116)**: `Project.hiddenWarnings` holds `{ codes, fingerprints }`. The Problems tab's context menu (right-click, long-press, Menu key or Shift+F10) offers Hide this warning, which stores a loose fingerprint, and Hide all TS#### warnings, which stores the code. The diagnostics slice keeps every diagnostic as `items` plus `hiddenItems`, so editor squiggles, the badge and the counts exclude hidden ones, and a Show hidden (n) toggle lists them. The hidden commands are `problems.hideWarning`, `problems.hideWarningCode`, `problems.unhideWarning` and `problems.unhideAll`. Only warnings can be hidden, never errors. In JavaScript mode `AnalysisPolicy` also drops TS2345, TS2769, TS2322, TS2339 and TS2488 diagnostics whose message names `never` (a `never[]` inferred from an empty array literal); they are kept under `@ts-check`, JavaScript + type checking, and TypeScript (PR 115).

**Analysis mode (P6D-02)**: `Project.analysisMode` is optional, and an absent value means JavaScript. The hidden command `project.setAnalysisMode` writes it. `DiagnosticService` and `CompilerClient.syncFiles` pass the mode along, and `startDiagnostics` re-analyzes when the active project's mode changes. The UI is `AnalysisModeControl` in Settings > Diagnostics, which is self-contained so it can move later, and `AnalysisModeIndicator` in the StatusBar, which follows `@ts-check` and `@ts-nocheck`.

**Project and file dialogs (P6B-03, P6B-05, P6B-06)**: the wizard, switcher, New File chooser and import dialog are driven by the `projectDialogs` slice. `file.newFile` opens the lazy `NewFileDialog` (`src/components/Dialogs/`), and `submitNewFile` in `fileCommands.ts` creates the file with template content. Rename and New Folder still use `NamePromptDialog`; its dead `new-file` mode was removed. `project.rename` and `project.delete` are hidden commands that take `args.projectId`. The switcher's inline rename and confirmed delete call them. `project.importGitHub` opens the import dialog, which loads the repository through `src/services/github/loadRepository.ts`. The dialog ships in the lazy Projects chunk.

The first run creates a starter project (`main.ts`, `index.html`, `styles.css`). Names are unique per folder and case-insensitive, and files need a supported extension.

DB v2 adds a `vault` store (out-of-line keys: `header`, `manifest`, `attempts`, `generation`, and `item:<id>`). It holds ciphertext only and is never included in ZIP or settings exports. Upgrading from v1 keeps all existing data. Writes still go through `IndexedDBService`. `putVaultImage` is a compare-and-set on `generation` in one transaction, so a stale tab cannot overwrite a newer vault or bring back an erased one; it locks instead.

**Vault threat-model notes (P6C-03).** The failed-attempt counter is saved before verifying and mirrored in `localStorage`, and the higher value wins. Rolling IndexedDB back is caught only if the mirror is higher, and clearing both resets the counter. Two tabs can race the counter. The `Authorization` string inside the worker cannot be wiped from memory.

## 5. Execution pipeline

1. `ExecutionService.run(entryFileId)` snapshots the project's files.
2. The Compiler worker transpiles every reachable `.ts/.tsx/.jsx/.js/.mjs` with `transpileModule` (target ES2022, ES modules). JSX/TSX uses the classic transform (`React.createElement`, overridable with a `/** @jsx h */` pragma); since there is no bundled React at runtime, the user supplies the factory, for example by importing React from a CDN URL. It also returns each file's relative import specifiers.
3. A fresh Execution worker receives the JS map, resolves `./` and `../` specifiers against virtual paths, and builds Blob URLs **leaf-first** (topological order), rewriting specifiers to Blob URLs, then `import()`s the entry.
4. `consoleBridge` patches `console.*` and serializes values into a structured, depth/size-limited tree (handles cycles, Maps, Sets, Errors, class instances, functions as summaries).
5. Lifecycle: `Idle → Starting → Running → Completed | Failed`, `Stopping` on user stop. Stop = `worker.terminate()`, then the service revokes all Blob URLs it issued.

**P4-02 status**: transpilation lives in `src/services/diagnostics/` (`transpile.ts`, `compiler.worker.ts`, `CompilerClient.ts`). The worker transpiles only files reachable from the entry through relative imports, probing extensions and `/index`. `analyze` and `syncFiles` are implemented by P4-07, and `format` by P4-10 (`src/services/diagnostics/format.ts`, a TypeScript language service). `instrument: true` is rejected until P5-01. `typescript` is imported only by the compiler worker modules. Since P4-07 the app starts a `CompilerClient` for diagnostics, so the compiler worker chunk (about 3.5 MB, plus lazily loaded lib `.d.ts` chunks) is in the build.

**P4-03 status**: the execution worker lives in `src/services/execution/` (`execution.worker.ts`, `runModules.ts`, `moduleResolver.ts`, `ExecutionWorkerClient.ts`). Path helpers are in `src/utils/virtualPath.ts`, which does not import `typescript`. `TranspiledModule` carries `importRanges` (exact specifier positions in the emitted code). Cycles and unresolved relative imports fail before any Blob URL is created, with a module-resolution error that shows the chain. Blob URLs are kept alive after the entry settles, so later dynamic imports work. They are released when the main thread terminates the worker (P4-04 owns that). A cycle created only by a string-literal `dynamic import()` is still reported as circular. The execution worker chunk does not appear in the build until P4-04 imports it.

**P4-04 status**: `ExecutionService` runs `Idle → Starting → Running → Completed | Failed`, with `Stopping` on Stop. The Execution worker stays alive after the entry finishes, because timers may still be pending. It ends on Stop, on the next Run, on a crash, or after a failed entry, and those endings also drop its Blob URLs. A stopped run ends as `Completed` with `stopped: true`. Run and Stop are `run.run` (F5) and `run.stop` (Shift+F5). The entry is chosen by the `entryFile` setting (Settings > Run), otherwise the active runnable file, then `main.ts`, then the first runnable file.

**P4-05 status**: the console path is the Execution worker (`consoleHook` and serializer in `src/services/console/`), then `ExecutionService` listeners, then `consoleBridge`, then the console slice (capped at 1000 entries, with an `errorCount` badge), then the Console tab. `console.clear` and `console.togglePreserve` are in `src/app/consoleCommands.ts`. The `preserveConsoleBetweenRuns` setting appears as a Keep between runs toggle in the Console tab. `ConsoleLevel` gained `clear`. `%s` and `%o` substitution and source locations are not done yet. P4-06 reuses `consoleHook` and the serializer inside the preview iframe.

Known limits (documented in README): bare npm specifiers unsupported offline (absolute `https://` URL imports work if the network allows); **circular relative imports are not supported** by the Blob strategy; workers have no DOM; infinite loops are stopped only by Stop (the debugger path has a step cap); a worker is not a security sandbox and can make network requests.

## 6. Preview pipeline

The preview iframe is sandboxed **without** `allow-same-origin`, so it has an opaque origin and cannot load Blob URLs created by the app. `PreviewService` therefore builds a self-contained `srcdoc`:

- Linked project CSS (`<link href="styles.css">`) is inlined as `<style>`.
- Project scripts are transpiled by the Compiler worker and delivered through an **import map whose entries are `data:` URLs**, so relative imports between project files work inside the opaque origin.
- A small injected bridge forwards `console.*` and errors to the parent via `postMessage`, tagged with a per-render token that the parent checks.

This is the highest technical risk in the plan, so Phase 4 starts with a spike (task P4-01) on iOS Safari/WebKit and Chromium before committing to it. Fallback: bundle preview scripts into a single inline module.

**Spike result (P4-01, `docs/spikes/P4-01.md`)**: the opaque-origin `srcdoc` with a data-URL import map works on Chromium and WebKit, and circular imports work in the preview. The single-inline-module fallback was not needed. (The circular-import limit in §5 applies to the execution path only.)

**P4-06 status**: `PreviewService` lives in `src/services/preview/`, and the preview slice is in `src/app/slices/preview.ts`. The panel renders `index.html` in a sandboxed iframe (`allow-scripts allow-modals allow-forms`, opaque origin). Modules are compiled by the Compiler worker and run through a `data:` URL import map, so circular imports work. Linked CSS is inlined, and the page's own import map is merged. `previewBridge.ts` is bundled into a classic script by the project's own `?iife-text` Vite plugin (`vite.config.ts`). Console output and errors are forwarded through the shared serializer, tagged with a per-render token (origin `preview`). Refresh is manual, and auto-refresh is debounced by 500 ms and controlled by the `previewAutoRefresh` setting. Commands are `preview.refresh`, `preview.toggleAutoRefresh` (View menu) and `preview.createIndex`. A srcdoc over 8 MB is shown as an error.

## 7. Diagnostics and statements

**AnalysisPolicy (P6D-01)**: `AnalysisPolicy.ts` is a pure module with no `typescript` import. `analyze.ts` routes every TypeScript diagnostic through it, using per-mode drop and downgrade tables. Parser diagnostics are never filtered. The old JavaScript denylist is gone. Language detection is in `src/utils/fileLanguage.ts`, is case-insensitive, and includes `.cjs`. `@ts-check` and `@ts-nocheck` are honored per file. `SyncFilesRequest` has an optional `analysisMode`, which defaults to `javascript`.

- The Compiler worker keeps a `LanguageService` over an in-memory virtual file system of the project, with lib `.d.ts` files (ES2022 + DOM) loaded lazily as raw assets and cached.
- Results: syntactic diagnostics (`source: "parser"`), semantic (`"compiler"`/`"semantic"`), and AST heuristics (unused locals, unreachable code, empty blocks: `"heuristic"`). JS files are checked with `checkJs` so undefined identifiers are reported.
- Requests are debounced on the main thread (setting) and versioned; stale responses are dropped.
- Statement analysis walks the AST and emits statements (not lines) with exact ranges and a classification (`Parsed Successfully`, `Contains Syntax Error`, `Contains Warning`, `Cannot Confidently Classify`).
- `DiagnosticFingerprint` = hash of category + code + file ID + normalized message + normalized source text of the enclosing node + coarse location bucket. Line numbers alone never decide identity.

**P4-07 status**: lib `.d.ts` files are Vite `?raw` chunks (ES5 through ES2022, DOM, decorators). Analysis sources are parser, semantic and heuristic. Heuristics include checker suggestions for unused and unreachable code, plus an empty-block AST pass. Each diagnostic has a fingerprint made from category, code, file ID, normalized message, enclosing statement text and a 20-line bucket, with no offset. JSX error 7026 is suppressed. Non-relative unresolved imports are reported as information. New files: `analyze.ts`, `libs.ts`, `DiagnosticService.ts`, `DiagnosticFingerprint.ts` and `startDiagnostics.ts`. The compiler protocol gained `syncFilesResult`.

**P4-09 status**: `statements.ts` runs in the Compiler worker. `analyze(includeStatements)` returns `StatementInfo[]`, each with a first-line preview and an id made of kind, text hash and occurrence. Classification, strongest first: Contains Syntax Error if a parser error lies inside the statement's range; else Cannot Confidently Classify if it comes after the file's first syntax error (parser recovery guesses); else Contains Warning if any other error or warning (type errors included) lies inside its range; else Parsed Successfully. Info-only diagnostics do not change the result. The Statements tab lists the active file only and says that parsing does not prove correctness. New files: `statementCommands.ts`, `StatementsTab`, `statementsModel.ts`, `statementHighlight.ts` and `slices/statements.ts`.

**P4-08 and P4-10 status**: the Problems tab (`src/components/BottomDock/tabs/ProblemsTab.tsx`) filters by severity and groups by file. The hidden `problems.goTo` command (`src/app/problemCommands.ts`) moves to a problem and highlights it. The diagnostics slice holds the filter and focus. Editor markers are in `src/components/Editor/diagnosticMarkers.ts`, and tapping a marker opens its tooltip (no hover, no new dependency). The Problems dock badge shows errors, or warnings when there are no errors.

**Shared Compiler client**: `main.tsx` creates one `CompilerClient` and gives it to `ExecutionService` and `startDiagnostics`, which registers it in `compilerRegistry.ts` for Format Document, so all three use one Compiler worker. Format Document (`edit.formatDocument`, Alt+Shift+F) is enabled only for `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs` and `.cjs` files. It uses the TypeScript language service, keeps semicolons and the file's own line endings (LF, CRLF or CR), indents with the Tab size setting, and refuses files with syntax errors.

## 8. Record-and-replay debugger

No `SharedArrayBuffer` (GitHub Pages cannot send COOP/COEP), so no live pausing.

1. The Compiler worker applies a TypeScript **custom transformer** before emit that inserts `__jspro.step(fileId, start, end, () => ({ ...locals }))` before each statement and `__jspro.enter/exit` around function bodies. Locals are taken from AST scope analysis; each read is wrapped to tolerate TDZ.
2. The trace runtime runs in a fresh Execution worker, records frames (location, call-stack depth and frames, serialized locals), and throws a sentinel when the step cap (setting, default 10,000) is hit.
3. The trace (or partial trace + exception) goes to `DebuggerService`; `TracePlayer` implements Step Forward/Back, Over/Into/Out (by recorded depth), and jump to next/previous breakpoint hit.

Documented limits: async callbacks and generators are recorded in the order they actually ran, so call depth across `await` reflects real execution, not source nesting; closures capture only variables declared in the instrumented scope chain; functions, DOM-like objects and very large values are summarized.

**Trace and replay (P5-01 to P5-04)**: instrumentation is opt-in through `transpileProject` options and returns `TranspileResult.sites` (`InstrumentSite[]`). The spike record is `docs/spikes/P5-01.md`; its limits are that `for await` waits are not suspended, namespaces are not instrumented, granularity is per statement, and derived constructors with parameter properties get no function frame. Trace runs use the Execution worker with `__jspro` installed (`traceRuntime.ts`). Frames are sent in batches of up to 500, or every 100 ms. The worker wraps `setTimeout` and `setInterval`, so delayed callbacks are recorded. A trace ends on the step cap, the size budget (locals stop at about 8 MB estimated, and the trace ends at 16 MB), the entry settling plus a 500 ms quiet window, Stop (the partial trace is kept), or a 30 s wall-clock cap on the main thread. A live interval at the quiet window ends the trace as `idle`, shown as "ended after inactivity". `ExecutionService.record()` shares Run's lifecycle and Stop, and `DebuggerService` stores the finished trace. Only pending timeouts keep a trace open: a pending promise or `fetch` does not, so code that runs after one settles more than 500 ms later is not recorded. Values are limited to depth 1, 8 items, 80 characters and 24 nodes. Each step captures at most 32 locals and about 200 nodes, and the call stack keeps the innermost 100 calls. Omitted locals are reported through `TraceFrame.localsOmitted` and `ExecutionTrace.capture`. The Debugger tab shows a stale-trace note when a traced file is edited after recording. Commands are `debug.recordTrace`, `debug.first`, `debug.back`, `debug.forward`, `debug.into`, `debug.over`, `debug.out`, `debug.last`, `debug.previousBreakpoint` and `debug.nextBreakpoint`. Hidden commands are `debug.goToStep`, `debug.goToLocation` and `debug.removeBreakpoint`.

**Breakpoints (P5-03)**: `BreakpointManager` mirrors the editor's per-tab `StateField` into the debugger slice and IndexedDB, debounced, with no schema change. Gutter gestures use pointer events with a 10px tap slop.

**Timeline (P5-05, P5-06)**: `DiagnosticTimelineService` records created, changed, resolved, reintroduced, severity-changed and location-changed events, plus one analysis-completed event per analysis that had other events. Each project keeps 2,000 events, and the oldest are pruned. `Diagnostic` gained an optional `looseFingerprint` (bucket-free). `PersistenceStore` gained `deleteTimelineEvents`, and the timeline slice has `truncated` for the tab to display. `CommandContext` gained `timeline?: DiagnosticTimelineService`, and `ConfirmRequest` gained `clear-timeline`. `DiagnosticTimelineService.clear(projectId)` deletes storage and resets the baseline. The timeline filter has severity and range.

**P5-08**: `CommandContext` has an optional diagnostics service, and `Command` has an optional `displayTitle` for state-dependent labels.

## 9. Command registry

`commands.ts` exports a typed registry: `{ id, title, category, shortcut?, when?(state), hidden?, run(ctx) }`. `execute(id, args?)` accepts optional arguments. The workspace is injected at construction (`new CommandRegistry({ store, workspace })`). Desktop menu bar, mobile action drawer, toolbars, the Quick-Symbol Toolbar visibility toggle, and keybindings are all generated from it. A command whose `when` is false renders disabled, never hidden-but-broken. Quick-Symbol insertion is editor text input (like a keystroke) and goes straight to the active `EditorView` via `insertQuickSymbol`, not through the registry.

**Post-Phase-4 UI notes**: menu grouping lives in `src/components/TopBar/menuModel.ts` as a declarative layout over registry command ids. Commands without a named slot are appended to their category. The `Debug` category is labelled Run / Debug, but its id stays `Debug`. Submenus open on hover, click or ArrowRight on desktop, and as an accordion on mobile. The reusable `ContextMenu` and `useContextMenu` live in `src/components/ContextMenu/` and back the editor context menu and the Console actions menu. Hidden commands `edit.cut`, `edit.copy` and `edit.paste` serve those menus. The `quickToolbarMode` setting (`symbols` or `navigation`) drives the Quick-Symbol Toolbar. Navigation keys live in `QuickSymbolToolbar/navKeys.ts` and call `EditorSession.navigate`.

**Version notifier (PR #53)**: the build id comes from `GITHUB_SHA`, and `version.json` is emitted beside `index.html` at build time. There is no service worker, so `VersionCheckService` polls `version.json` every 60 seconds with a no-store fetch and a cache-busting query. An update shows `UpdateDialog`, and the `notifyOnUpdate` setting controls it. The offered build id is kept in `sessionStorage`, so a reload that still gets cached Pages HTML does not prompt again for the same build.

**Mobile dock**: `useHideDockOnKeyboard` hides the whole bottom dock (kept mounted, `display: none`) while `visualViewport` reports a keyboard inset of at least 120 px and an editable element outside the dock has focus. Nothing is written to the store, so the dock restores exactly as it was when the keyboard closes; focus inside the dock keeps it visible. While hidden, a dock open/tab change or a run starting blurs the editor (dismissing the keyboard) so Run, Analyze and the dock menu entries can show the dock.

**Userscripts (P6-01, P6-03, P6-04, P6-06)**: `src/services/export/userscriptMetadata.ts` (`parseUserscript`, `findMetadataProblem`, `updateMetadata`, `blockText`, `removeMetadata`, `createMetadataBlock`) parses and writes the `==UserScript==` block. `UserscriptMetadata` has `directives`, `lines`, `blockStart`/`blockEnd` (string offsets), `startLine`/`endLine` (0-based marker lines) and `lineEnding`. Untouched lines round-trip byte for byte. An unterminated block makes `parseUserscript` return null, and `findMetadataProblem` reports it. The userscript slice (`editorOpen`, `targetFileId`, open and close) and the registration files `userscriptCommands.ts` and `userscriptExportCommands.ts` are each called once from `registerCoreCommands`. Exports live in `src/services/export/UserscriptExporter.ts` and `openInNewTab.ts`, under File > Userscript. Compiled export goes through `CompilerClient.transpile` via `compileUserscript.ts`. Open in New Tab for TypeScript opens the tab synchronously, then navigates to the Blob URL (`openProducedInNewTab`). Notifications accept an optional action `{ label, commandId }`.

**Userscript Editor (P6-02)**: `userscript.openEditor` (`src/app/userscriptCommands.ts`) sets the userscript slice's target file. `UserscriptEditorHost`, mounted once in `AppLayout`, lazy-loads the `UserscriptEditor` chunk (`src/components/UserscriptEditor/`). Apply calls `EditorSession.replaceLines(fileId, fromLine, toLine, text, expectedOld?)`. That edit is isolated from typing history and addresses CodeMirror line ranges, never string offsets, so CRLF and BOM survive. The `expectedOld` guard refuses the write if the block text has drifted. Form state and validation live in `model.ts`, which is unit-tested without React.

## 10. Build and deploy

- Changelog: the About dialog's changelog is `src/data/changelog.json`, loaded by a dynamic import (a lazy chunk) in `src/services/changelog/changelog.ts`, which validates every entry. The boot splash in `index.html` shows the logo (`public/logo-512.webp`) above the progress bar and fades it out over 250 ms, skipped under `prefers-reduced-motion`.
- Accessibility (P7-06): `@axe-core/playwright` runs in `tests/e2e/a11y.spec.ts` on every surface in all three themes, and fails on serious or critical findings. One allow-list entry covers `.cm-scroller` (scrollable-region-focusable). The app-wide dialog focus trap is `useDialogTabTrap` in `src/hooks/trapTabFocus.ts`, installed in `App.tsx`. It relies on `aria-modal`, so every new modal dialog must set `aria-modal="true"`.
- Vite `base: "/JSPro/"` (repo name, case-sensitive) for `vite build` and `vite preview`; the dev server uses `/`. Playwright runs against the built site under `/JSPro/`.
- Workers via `new Worker(new URL("./x.worker.ts", import.meta.url), { type: "module" })` so Vite bundles them with hashed paths under the base.
- Single-page app, no client routing, so refreshes never 404.
- `deploy.yml`: checkout → setup Node (LTS) → `npm ci` → `tsc --noEmit` → Vitest → Playwright (Chromium + WebKit, desktop + mobile profiles) → `vite build` → `actions/upload-pages-artifact` → `actions/deploy-pages`. Deploy only on `main` and only if every step passes. Repository Settings → Pages must be set to "GitHub Actions" (one-time manual step).

**Bundle rule (P4-11)**: main-bundle code must not import CodeMirror at runtime, only types. Commands and the toolbar reach CodeMirror only through `EditorSession` methods. CodeMirror is a lazy chunk of about 523 kB, and `npm run check:bundle` in CI fails if the entry chunk goes over 600 kB. PR #55 raised the budget from 450 kB at Ian's request. The Debugger and Timeline tabs are lazy chunks. `npm run check:ts-guard` (`scripts/check-main-thread-ts.mjs`, a CI step after `check:bundle`) fails if any chunk statically reachable from `index.html` contains TypeScript compiler markers. The first diagnostics run waits for first paint and idle (`src/services/diagnostics/idleGate.ts`, through `DiagnosticService`'s start gate), so the Compiler worker, with its `typescript` and `lib.dom` payloads, is never requested during boot. The entry chunk is about 508 kB. `index.html` shows a boot splash with a stage-based progress bar, which is removed after the first render.

## 11. Decisions made in this proposal

| # | Decision | Alternative rejected |
| :--- | :--- | :--- |
| D1 | Single Compiler worker owns all TypeScript work | Load TS in both workers (slower runs, double memory) |
| D2 | Custom store over `useSyncExternalStore` | Zustand/Redux (extra dependency) |
| D3 | Thin promise wrapper over raw IndexedDB; `fake-indexeddb` in tests | `idb` / Dexie |
| D4 | Preview via `srcdoc` + data-URL import map (spike first) | Blob URLs (blocked by opaque origin) or `allow-same-origin` (unsafe) |
| D5 | Debugger instrumentation as a TS transformer in the Compiler worker | Babel (extra multi-MB dependency) |
| D6 | One `EditorView`, per-tab `EditorState` cache | One view per tab (memory, mobile perf) |
| D7 | CSS Modules + CSS custom properties for theme tokens | CSS-in-JS / Tailwind |
| D8 | Pin `typescript` to 6.0.x for the in-browser Compiler API | TypeScript 7.x: the native (Go) compiler ships no JS `transpileModule`/`LanguageService` that can run in a Web Worker |
| D-F | Argon2id via `hash-wasm` for the vault key derivation (Ian, 2026-12-07) | PBKDF2 via WebCrypto: no dependency, but far cheaper to attack offline with GPUs |
| D-G | A token may be stored only inside the vault, encrypted; session-only entry stays (supersedes D-D) | Session-only tokens everywhere (D-D) |
| D-H | In JavaScript mode, "possibly null", TS2339 and (amended 2026-12-12) TS2367, TS2678, TS2871 and TS2869 diagnostics are warnings; warnings can be hidden per project (Ian) | Errors in every mode (noisy for plain JS) |
| D-I | Analysis-mode selector: JavaScript or JavaScript + type checking; .ts/.tsx are always TypeScript (Ian, 2026-12-10) | A per-file mode selector |
