import { detectLineSeparator } from "./lineSeparator";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, isolateHistory, redo, redoDepth, selectAll, undo, undoDepth } from "@codemirror/commands";
import {
  bracketMatching,
  codeFolding,
  foldable,
  foldAll,
  foldCode,
  foldedRanges,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  unfoldAll,
  unfoldCode,
} from "@codemirror/language";
import {
  closeSearchPanel,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  searchPanelOpen,
} from "@codemirror/search";
import { Compartment, EditorSelection, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import type { Diagnostic } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import type { EditorViewSnapshot } from "../../types/project";
import type { DocumentSource, EditorDocument } from "./documents";
import { insertQuickSymbol } from "../QuickSymbolToolbar/insertSymbol";
import { runNavKey, type NavKeyId } from "../QuickSymbolToolbar/navKeys";
import type { QuickSymbol } from "../QuickSymbolToolbar/symbols";
import {
  breakpointExtensions,
  breakpointLines,
  breakpointsChanged,
  setBreakpointLines,
  toggleBreakpointAtCursor,
  type BreakpointSink,
} from "./breakpointGutter";
import { revealStatementRange, statementHighlight } from "./statementHighlight";
import { diagnosticMarkers, marksForFile, revealDiagnosticRange, setDiagnosticMarks } from "./diagnosticMarkers";
import { autocompleteUi, scriptCompletionSource, type CompletionBackend } from "./autocomplete";
import { isScriptLanguage, languageExtension, languageForFileName } from "./languages";
import { editorDarkExtension, editorTheme } from "./theme";

/** True when the primary pointer is coarse (finger). Desktop keeps the compact fold gutter. */
export function isTouchPointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/** Editor options that can change while documents stay open. */
export interface EditorOptions {
  tabSize: number;
  lineWrapping: boolean;
  fontFamily: string;
}

/** Where cursor and scroll positions are remembered across reloads. */
export interface ViewStateSink {
  get(id: FileId): EditorViewSnapshot | undefined;
  record(snapshot: EditorViewSnapshot): void;
}

/** 1-based cursor line and column shown in the status bar. */
export interface CursorPosition {
  line: number;
  column: number;
}

interface CachedTab {
  state: EditorState;
  /** Scroll position captured with `view.scrollSnapshot()`. */
  scroll: StateEffect<unknown> | null;
  optionsVersion: number;
}

/**
 * One shared `EditorView` plus a saved `EditorState` per open file (ARCHITECTURE D6).
 * Switching files swaps state on the view, so content, selection, undo history and
 * scroll position survive. Framework-free: React only creates and destroys it.
 */
export class EditorSession {
  readonly view: EditorView;
  private readonly tabs = new Map<FileId, CachedTab>();
  private readonly tabSizeCompartment = new Compartment();
  private readonly wrapCompartment = new Compartment();
  private readonly fontCompartment = new Compartment();
  private readonly darkCompartment = new Compartment();
  /** CodeMirror light/dark flag; colours themselves come from CSS variables. Driven by ThemeService. */
  private dark = true;
  private activeId: FileId | null = null;
  private diagnostics: readonly Diagnostic[] = [];
  private options: EditorOptions;
  private optionsVersion = 0;
  private cursor: CursorPosition | null = null;
  private readonly cursorListeners = new Set<() => void>();

  constructor(
    parent: HTMLElement,
    private readonly documents: DocumentSource,
    options: EditorOptions,
    private readonly viewStates?: ViewStateSink,
    private readonly breakpoints?: BreakpointSink,
    /** The compiler used for completions; read per request so a restarted worker is picked up. */
    private readonly completionBackend?: () => CompletionBackend | null,
  ) {
    this.options = options;
    this.view = new EditorView({
      parent,
      state: EditorState.create({ doc: "", extensions: this.optionExtensions() }),
    });
  }

  get activeFileId(): FileId | null {
    return this.activeId;
  }

  /** Main cursor as 1-based line and column of the active file, or null when no file is shown. Stable between changes. */
  cursorPosition(): CursorPosition | null {
    return this.cursor;
  }

  subscribeCursor(listener: () => void): () => void {
    this.cursorListeners.add(listener);
    return () => {
      this.cursorListeners.delete(listener);
    };
  }

  private refreshCursor(): void {
    let next: CursorPosition | null = null;
    if (this.activeId !== null) {
      const head = this.view.state.selection.main.head;
      const line = this.view.state.doc.lineAt(head);
      next = { line: line.number, column: head - line.from + 1 };
    }
    const prev = this.cursor;
    if (prev === next || (prev !== null && next !== null && prev.line === next.line && prev.column === next.column)) return;
    this.cursor = next;
    for (const listener of [...this.cursorListeners]) listener();
  }

  /** Makes `id` the file shown in the view. Unknown ids are ignored. */
  activate(id: FileId): void {
    if (id === this.activeId) return;
    const doc = this.documents.get(id);
    if (doc === undefined) return;
    this.saveActive();

    const cached = this.tabs.get(id);
    let state = cached?.state ?? this.createState(doc);
    if (cached !== undefined && cached.optionsVersion !== this.optionsVersion) {
      state = state.update({ effects: this.optionEffects() }).state;
    }
    // Cached states may hold markers from an older analysis; always start from the latest.
    state = state.update({ effects: setDiagnosticMarks(marksForFile(this.diagnostics, id, state.doc)) }).state;
    // The store is the source of truth between visits (the Debugger tab can change it too).
    if (this.breakpoints !== undefined) state = state.update({ effects: setBreakpointLines(this.breakpoints.linesOf(id)) }).state;
    this.view.setState(state);
    this.activeId = id;
    this.refreshCursor();
    if (cached?.scroll) this.view.dispatch({ effects: cached.scroll });
    else this.restoreScroll(id);
  }

  /** Applies a saved scroll position to a file opened without in-session scroll state (a reload). */
  private restoreScroll(id: FileId): void {
    const top = this.viewStates?.get(id)?.scrollTop;
    if (top === undefined || top <= 0) return;
    const apply = () => {
      if (this.activeId === id) this.view.scrollDOM.scrollTop = top;
    };
    apply();
    // The first layout pass may not know the document height yet.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
  }

  private snapshotOf(id: FileId): EditorViewSnapshot {
    const { main } = this.view.state.selection;
    return { fileId: id, selectionAnchor: main.anchor, selectionHead: main.head, scrollTop: this.view.scrollDOM.scrollTop };
  }

  private recordActive(): void {
    if (this.activeId !== null) this.viewStates?.record(this.snapshotOf(this.activeId));
  }

  cachedFileIds(): FileId[] {
    return [...this.tabs.keys()];
  }

  /** Forgets a closed file's state, including its undo history. */
  discard(id: FileId): void {
    this.tabs.delete(id);
    if (this.activeId === id) {
      this.activeId = null;
      this.view.setState(EditorState.create({ doc: "", extensions: this.optionExtensions() }));
      this.refreshCursor();
    }
  }

  setOptions(options: EditorOptions): void {
    if (
      options.tabSize === this.options.tabSize &&
      options.lineWrapping === this.options.lineWrapping &&
      options.fontFamily === this.options.fontFamily
    ) {
      return;
    }
    this.options = options;
    this.optionsVersion += 1;
    // Cached tabs are reconfigured lazily when they are next activated.
    this.view.dispatch({ effects: this.optionEffects() });
  }

  /** Sets CodeMirror's dark/light flag. Cached tabs pick it up when next activated. */
  setDark(dark: boolean): void {
    if (dark === this.dark) return;
    this.dark = dark;
    this.optionsVersion += 1;
    this.view.dispatch({ effects: this.darkCompartment.reconfigure(editorDarkExtension(dark)) });
  }

  /** Replaces the problem markers. Files that are not shown pick theirs up when activated. */
  setDiagnostics(items: readonly Diagnostic[]): void {
    this.diagnostics = items;
    if (this.activeId === null) return;
    this.view.dispatch({ effects: setDiagnosticMarks(marksForFile(items, this.activeId, this.view.state.doc)) });
  }

  /** Shows a problem: activates its file, selects and highlights the range, and opens its tooltip. */
  revealProblem(fileId: FileId, target: Parameters<typeof revealDiagnosticRange>[1]): boolean {
    this.activate(fileId);
    if (this.activeId !== fileId) return false;
    return revealDiagnosticRange(this.view, target);
  }

  /** Shows a statement: activates its file, selects its range and highlights it. */
  revealStatement(fileId: FileId, target: Parameters<typeof revealStatementRange>[1]): boolean {
    this.activate(fileId);
    if (this.activeId !== fileId) return false;
    return revealStatementRange(this.view, target);
  }

  // Edit operations. Callers outside this lazily loaded chunk (commands, toolbar) go through
  // these so that the main bundle never imports CodeMirror directly.
  canUndo(): boolean {
    return undoDepth(this.view.state) > 0;
  }
  canRedo(): boolean {
    return redoDepth(this.view.state) > 0;
  }
  isSearchOpen(): boolean {
    return searchPanelOpen(this.view.state);
  }
  undo(): void {
    undo(this.view);
  }
  redo(): void {
    redo(this.view);
  }
  selectAll(): void {
    selectAll(this.view);
  }
  /** Selected text (ranges joined by line breaks), or "" when nothing is selected. */
  selectedText(): string {
    const { state } = this.view;
    return state.selection.ranges
      .filter((r) => !r.empty)
      .map((r) => state.sliceDoc(r.from, r.to))
      .join(state.lineBreak);
  }
  hasSelection(): boolean {
    return this.view.state.selection.ranges.some((r) => !r.empty);
  }
  /** Replaces every selection range with `text` (inserts at the cursor when empty). */
  replaceSelection(text: string, userEvent: "input.paste" | "delete.cut"): void {
    this.view.dispatch(this.view.state.replaceSelection(text), { userEvent, scrollIntoView: true });
  }
  openSearch(): void {
    openSearchPanel(this.view);
  }
  closeSearch(): void {
    closeSearchPanel(this.view);
  }
  /** Fold at Cursor is offered only on a foldable line that is not already folded. */
  canFoldAtCursor(): boolean {
    const line = this.cursorLine();
    return foldable(this.view.state, line.from, line.to) !== null && !this.lineHasFold(line.from, line.to);
  }
  canUnfoldAtCursor(): boolean {
    const line = this.cursorLine();
    return this.lineHasFold(line.from, line.to);
  }
  foldAtCursor(): void {
    foldCode(this.view);
  }
  unfoldAtCursor(): void {
    unfoldCode(this.view);
  }
  /** Fold All needs at least one foldable block that is not folded yet. */
  canFoldAll(): boolean {
    const { state } = this.view;
    for (let n = 1; n <= state.doc.lines; n++) {
      const line = state.doc.line(n);
      if (foldable(state, line.from, line.to) !== null && !this.lineHasFold(line.from, line.to)) return true;
    }
    return false;
  }
  canUnfoldAll(): boolean {
    return foldedRanges(this.view.state).iter().value !== null;
  }
  foldAll(): void {
    foldAll(this.view);
  }
  unfoldAll(): void {
    unfoldAll(this.view);
  }
  private cursorLine() {
    return this.view.state.doc.lineAt(this.view.state.selection.main.head);
  }
  /** True when a folded range starts on this line, so Unfold has something to reveal. */
  private lineHasFold(from: number, to: number): boolean {
    let folded = false;
    foldedRanges(this.view.state).between(from, to, () => {
      folded = true;
      return false;
    });
    return folded;
  }
  /** Name of the file being edited, used to pick formatting rules. */
  activeFileName(): string | null {
    return this.activeId === null ? null : (this.documents.get(this.activeId)?.name ?? null);
  }
  /** Text of the file being edited, in its own line separator. */
  activeText(): string {
    return this.view.state.sliceDoc();
  }
  /**
   * Replaces the active document with `next` as one undoable change that touches only the differing
   * span, so the cursor and folds elsewhere survive. Returns false (and changes nothing) when the
   * file or its text is no longer what `expected` was read from.
   */
  replaceIfUnchanged(id: FileId, expected: string, next: string): boolean {
    if (this.activeId !== id || this.activeText() !== expected) return false;
    let start = 0;
    const max = Math.min(expected.length, next.length);
    while (start < max && expected.charCodeAt(start) === next.charCodeAt(start)) start++;
    let endOld = expected.length;
    let endNew = next.length;
    while (endOld > start && endNew > start && expected.charCodeAt(endOld - 1) === next.charCodeAt(endNew - 1)) {
      endOld--;
      endNew--;
    }
    if (start === endOld && start === endNew) return true;
    this.view.dispatch({ changes: { from: start, to: endOld, insert: next.slice(start, endNew) }, userEvent: "input.format" });
    return true;
  }
  /**
   * Replaces whole lines `fromLine..toLine` (0-based, inclusive) of the active document with `text` as one
   * undoable change that is never merged with neighbouring typing. Works on CodeMirror lines, not string
   * offsets, because a CRLF break is one document position but two string characters. When `expectedOld`
   * is given the replaced lines must read exactly that (joined with the document's own separator), so a
   * file that changed or whose line numbers disagree (mixed line endings) is refused. Returns false and
   * changes nothing when the file is not the active one, the range is invalid, or the text differs.
   */
  replaceLines(id: FileId, fromLine: number, toLine: number, text: string, expectedOld?: string): boolean {
    if (this.activeId !== id) return false;
    const doc = this.view.state.doc;
    if (!Number.isInteger(fromLine) || !Number.isInteger(toLine) || fromLine < 0 || toLine < fromLine || toLine >= doc.lines) return false;
    const from = doc.line(fromLine + 1).from;
    const to = doc.line(toLine + 1).to;
    if (expectedOld !== undefined && this.view.state.sliceDoc(from, to) !== expectedOld) return false;
    if (this.view.state.sliceDoc(from, to) === text) return true;
    this.view.dispatch({ changes: { from, to, insert: text }, annotations: isolateHistory.of("full"), scrollIntoView: false });
    return true;
  }
  /**
   * Redraws the gutter from the store after something outside the editor changed `fileId`'s breakpoints
   * (the Debugger tab's Remove). Files that are not shown resync when activated.
   */
  syncBreakpoints(fileId: FileId): void {
    if (this.activeId !== fileId || this.breakpoints === undefined) return;
    this.view.dispatch({ effects: setBreakpointLines(this.breakpoints.linesOf(fileId)) });
  }

  /** Toggles a breakpoint on the cursor's line and returns that 1-based line. */
  toggleBreakpointAtCursor(): number {
    return toggleBreakpointAtCursor(this.view);
  }
  insertSymbol(symbol: QuickSymbol): boolean {
    return insertQuickSymbol(this.view, symbol);
  }

  /** Cursor movement / forward delete from the mobile toolbar's navigation keys. */
  navigate(key: NavKeyId): boolean {
    return runNavKey(this.view, key);
  }

  destroy(): void {
    this.view.destroy();
    this.tabs.clear();
    this.activeId = null;
    this.cursorListeners.clear();
  }

  private saveActive(): void {
    if (this.activeId === null) return;
    this.recordActive();
    this.tabs.set(this.activeId, {
      state: this.view.state,
      scroll: this.view.scrollSnapshot(),
      optionsVersion: this.optionsVersion,
    });
  }

  private createState(doc: EditorDocument): EditorState {
    const saved = this.viewStates?.get(doc.id);
    const length = doc.content.length;
    const clamp = (n: number) => Math.max(0, Math.min(length, n));
    return EditorState.create({
      doc: doc.content,
      selection:
        saved === undefined ? undefined : EditorSelection.single(clamp(saved.selectionAnchor), clamp(saved.selectionHead)),
      extensions: [
        EditorState.lineSeparator.of(detectLineSeparator(doc.content)),
        this.baseExtensions(),
        languageExtension(languageForFileName(doc.name)),
        ...(isScriptLanguage(languageForFileName(doc.name)) ? [this.completionSourceExtension()] : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) this.documents.update(doc.id, update.state.sliceDoc());
          if (breakpointsChanged(update) && this.activeId === doc.id) this.breakpoints?.replace(doc.id, breakpointLines(update.state));
          if ((update.selectionSet || update.docChanged) && this.activeId === doc.id) {
            this.recordActive();
            this.refreshCursor();
          }
        }),
        EditorView.domEventHandlers({
          scroll: () => {
            if (this.activeId === doc.id) this.recordActive();
          },
        }),
      ],
    });
  }

  private completionSourceExtension(): Extension {
    return scriptCompletionSource({
      backend: () => this.completionBackend?.() ?? null,
      file: () => {
        const id = this.activeId;
        if (id === null) return null;
        const doc = this.documents.get(id);
        if (doc === undefined) return null;
        return { fileId: id, path: this.documents.pathOf?.(id) ?? doc.name };
      },
    });
  }

  private optionExtensions(): Extension {
    return [
      this.tabSizeCompartment.of(this.tabSizeExtension()),
      this.wrapCompartment.of(this.options.lineWrapping ? EditorView.lineWrapping : []),
      this.fontCompartment.of(this.fontExtension()),
      this.darkCompartment.of(editorDarkExtension(this.dark)),
      autocompleteUi(),
    ];
  }

  private optionEffects(): StateEffect<unknown>[] {
    return [
      this.tabSizeCompartment.reconfigure(this.tabSizeExtension()),
      this.wrapCompartment.reconfigure(this.options.lineWrapping ? EditorView.lineWrapping : []),
      this.fontCompartment.reconfigure(this.fontExtension()),
      this.darkCompartment.reconfigure(editorDarkExtension(this.dark)),
    ];
  }

  private tabSizeExtension(): Extension {
    return [EditorState.tabSize.of(this.options.tabSize), indentUnit.of(" ".repeat(this.options.tabSize))];
  }

  private fontExtension(): Extension {
    return EditorView.theme({
      ".cm-scroller": { fontFamily: this.options.fontFamily },
    });
  }

  private baseExtensions(): Extension {
    return [
      this.optionExtensions(),
      editorTheme,
      // Before lineNumbers() so the breakpoint column sits to its left.
      breakpointExtensions(),
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      // Touch devices get Fold / Unfold at Cursor in the Edit menu instead of a gutter too small to tap.
      ...(isTouchPointer() ? [] : [foldGutter()]),
      codeFolding(),
      drawSelection(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      diagnosticMarkers(),
      statementHighlight(),
      search({ top: true }),
      // Mobile keyboards: no auto-capitalize, autocorrect or spellcheck inside code.
      EditorView.contentAttributes.of({
        autocapitalize: "off",
        autocorrect: "off",
        spellcheck: "false",
        "aria-label": "Code editor",
      }),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap]),
    ];
  }
}
