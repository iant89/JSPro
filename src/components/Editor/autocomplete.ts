import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, tooltips } from "@codemirror/view";
import type { CompletionDetailsResult, CompletionItem, CompletionsResult, VirtualFile } from "../../types/protocol";

/** The slice of `CompilerClient` completion needs (a fake in tests). */
export interface CompletionBackend {
  completions(file: VirtualFile, position: number, triggerCharacter?: string): Promise<CompletionsResult>;
  completionDetails(file: VirtualFile, position: number, name: string, source?: string): Promise<CompletionDetailsResult>;
}

/** Identity of the file being edited, as the compiler worker knows it. */
export interface CompletionFile {
  fileId: string;
  path: string;
}

export interface CompletionHost {
  /** The compiler, or null while none is running (the keyword/snippet fallback still works). */
  backend(): CompletionBackend | null;
  /** The active file's identity, or null when nothing is open. */
  file(): CompletionFile | null;
}

/** Longest the popup waits for the worker (first use loads the lib files). */
const REQUEST_TIMEOUT_MS = 2500;

const TYPE_BY_KIND: Record<string, string> = {
  function: "function",
  "local function": "function",
  method: "method",
  construct: "method",
  call: "method",
  index: "property",
  property: "property",
  getter: "property",
  setter: "property",
  var: "variable",
  "local var": "variable",
  let: "variable",
  parameter: "variable",
  alias: "variable",
  const: "constant",
  "enum member": "constant",
  class: "class",
  "local class": "class",
  interface: "interface",
  type: "type",
  "type parameter": "type",
  "primitive type": "type",
  enum: "enum",
  module: "namespace",
  "external module name": "namespace",
  directory: "namespace",
  keyword: "keyword",
};

export function completionType(kind: string): string {
  return TYPE_BY_KIND[kind] ?? "text";
}

/** TypeScript's `sortText` starts with a two digit priority (10 = locals ... 18 = plain JS identifiers). */
export function completionBoost(sortText: string): number {
  const n = Number.parseInt(sortText.slice(0, 2), 10);
  if (Number.isNaN(n)) return 0;
  return Math.max(-99, Math.min(99, (15 - n) * 10));
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | null> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });

function detailsElement(d: CompletionDetailsResult): HTMLElement | null {
  if (d.display === "" && d.documentation === "") return null;
  const root = document.createElement("div");
  root.className = "cm-completion-details";
  if (d.display !== "") {
    const code = document.createElement("code");
    code.className = "cm-completion-signature";
    code.textContent = d.display;
    root.append(code);
  }
  if (d.documentation !== "") {
    const doc = document.createElement("div");
    doc.className = "cm-completion-doc";
    doc.textContent = d.documentation;
    root.append(doc);
  }
  return root;
}

/**
 * Completion source backed by the Compiler worker's language service. Keywords and snippets are left
 * to `@codemirror/lang-javascript` (its language data runs alongside this source), so keyword entries
 * from TypeScript are dropped to avoid duplicates. Any failure or timeout yields no result, which
 * leaves the fallback list in place.
 */
export function typeScriptCompletionSource(host: CompletionHost): CompletionSource {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const backend = host.backend();
    const identity = host.file();
    if (backend === null || identity === null) return null;
    const word = context.matchBefore(/[\w$]*/);
    if (word === null) return null;
    const afterDot = word.from > 0 && context.state.sliceDoc(word.from - 1, word.from) === ".";
    // Typing a word or a member access opens the popup; anything else needs an explicit request.
    if (!context.explicit && word.from === word.to && !afterDot) return null;

    // `Text.toString()` joins lines with "\n", so CodeMirror positions equal string offsets.
    const file: VirtualFile = { fileId: identity.fileId, path: identity.path, content: context.state.doc.toString() };
    const position = context.pos;
    const res = await withTimeout(backend.completions(file, position, afterDot ? "." : undefined), REQUEST_TIMEOUT_MS);
    if (res === null || context.aborted) return null;

    const seen = new Set<string>();
    const options: Completion[] = [];
    for (const item of res.items) {
      if (item.kind === "keyword" || item.kind === "warning" || seen.has(item.name)) continue;
      seen.add(item.name);
      options.push(toCompletion(item, backend, file, position));
    }
    if (options.length === 0) return null;
    return { from: word.from, options, validFor: /^[\w$]*$/ };
  };
}

function toCompletion(item: CompletionItem, backend: CompletionBackend, file: VirtualFile, position: number): Completion {
  const completion: Completion = {
    label: item.name,
    type: completionType(item.kind),
    boost: completionBoost(item.sortText),
    info: async () => {
      const d = await withTimeout(backend.completionDetails(file, position, item.name, item.source), REQUEST_TIMEOUT_MS);
      return d === null ? null : detailsElement(d);
    },
  };
  if (item.optional) completion.detail = "optional";
  if (item.insertText !== undefined && item.replaceStart !== undefined && item.replaceEnd !== undefined) {
    const { insertText, replaceStart, replaceEnd } = item;
    // e.g. `obj.x` -> `obj?.["x"]`: TypeScript replaces a span that starts before the typed word.
    completion.apply = (view, _c, from, to) => {
      const start = Math.min(from, replaceStart);
      const end = Math.max(to, replaceEnd);
      view.dispatch({
        changes: { from: start, to: end, insert: insertText },
        selection: { anchor: start + insertText.length },
        userEvent: "input.complete",
      });
    };
  }
  return completion;
}

/** Visual-viewport rectangle of the editor, so the popup stays above the keyboard and inside the pane. */
function tooltipSpace(view: EditorView): { left: number; right: number; top: number; bottom: number } {
  const r = view.dom.getBoundingClientRect();
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  const viewportTop = vv?.offsetTop ?? 0;
  const viewportBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const viewportLeft = vv?.offsetLeft ?? 0;
  const viewportRight = vv ? vv.offsetLeft + vv.width : window.innerWidth;
  return {
    left: Math.max(r.left, viewportLeft),
    right: Math.min(r.right, viewportRight),
    top: Math.max(r.top, viewportTop),
    bottom: Math.min(r.bottom, viewportBottom),
  };
}

/**
 * The popup, present in every editor state (including the empty one) so that swapping files never
 * removes the plugin while one of its timers is pending. Sources come from language data.
 */
export function autocompleteUi(): Extension {
  return [autocompletion({ activateOnTyping: true, maxRenderedOptions: 60, icons: true }), tooltips({ tooltipSpace })];
}

/**
 * The TypeScript-backed source for script files. The fallback (keywords, snippets, identifiers in the
 * file) comes from the language extension's own data.
 */
export function scriptCompletionSource(host: CompletionHost): Extension {
  const source = typeScriptCompletionSource(host);
  return EditorState.languageData.of(() => [{ autocomplete: source }]);
}
