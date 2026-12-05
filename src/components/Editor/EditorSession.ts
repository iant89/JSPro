import { detectLineSeparator } from "./lineSeparator";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  bracketMatching,
  codeFolding,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
} from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import type { FileId } from "../../types/ids";
import type { DocumentSource, EditorDocument } from "./documents";
import { languageExtension, languageForFileName } from "./languages";
import { editorTheme } from "./theme";

/** Editor options that can change while documents stay open. */
export interface EditorOptions {
  tabSize: number;
  lineWrapping: boolean;
  fontFamily: string;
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
  private activeId: FileId | null = null;
  private options: EditorOptions;
  private optionsVersion = 0;

  constructor(
    parent: HTMLElement,
    private readonly documents: DocumentSource,
    options: EditorOptions,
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
    this.view.setState(state);
    if (cached?.scroll) this.view.dispatch({ effects: cached.scroll });
    this.activeId = id;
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

  destroy(): void {
    this.view.destroy();
    this.tabs.clear();
    this.activeId = null;
  }

  private saveActive(): void {
    if (this.activeId === null) return;
    this.tabs.set(this.activeId, {
      state: this.view.state,
      scroll: this.view.scrollSnapshot(),
      optionsVersion: this.optionsVersion,
    });
  }

  private createState(doc: EditorDocument): EditorState {
    return EditorState.create({
      doc: doc.content,
      extensions: [
        EditorState.lineSeparator.of(detectLineSeparator(doc.content)),
        this.baseExtensions(),
        languageExtension(languageForFileName(doc.name)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) this.documents.update(doc.id, update.state.sliceDoc());
        }),
      ],
    });
  }

  private optionExtensions(): Extension {
    return [
      this.tabSizeCompartment.of(this.tabSizeExtension()),
      this.wrapCompartment.of(this.options.lineWrapping ? EditorView.lineWrapping : []),
      this.fontCompartment.of(this.fontExtension()),
    ];
  }

  private optionEffects(): StateEffect<unknown>[] {
    return [
      this.tabSizeCompartment.reconfigure(this.tabSizeExtension()),
      this.wrapCompartment.reconfigure(this.options.lineWrapping ? EditorView.lineWrapping : []),
      this.fontCompartment.reconfigure(this.fontExtension()),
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
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      codeFolding(),
      drawSelection(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightActiveLine(),
      highlightSelectionMatches(),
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
