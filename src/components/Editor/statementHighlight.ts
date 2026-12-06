import { EditorSelection, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { rangeInDoc } from "./diagnosticMarkers";

const setActive = StateEffect.define<{ from: number; to: number } | null>();

const activeField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    // Typing changes what the statement is: the highlight would describe text that is gone.
    let next = tr.docChanged ? Decoration.none : value;
    for (const e of tr.effects) {
      if (!e.is(setActive)) continue;
      const r = e.value;
      const length = tr.newDoc.length;
      next =
        r === null || length === 0
          ? Decoration.none
          : Decoration.set([Decoration.mark({ class: "cm-statement-active" }).range(Math.min(r.from, length - 1), Math.max(Math.min(r.from, length - 1) + 1, Math.min(r.to, length)))]);
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Highlights the statement chosen in the Statements tab until the document changes. */
export function statementHighlight(): Extension {
  return activeField;
}

/** Selects the statement's range, scrolls it into view and highlights it. Does not take focus (no keyboard pop-up on phones). */
export function revealStatementRange(view: EditorView, target: Parameters<typeof rangeInDoc>[1]): void {
  const range = rangeInDoc(view.state.doc, target);
  if (range === null) return;
  const length = view.state.doc.length;
  const from = Math.max(0, Math.min(range.from, length));
  const to = Math.max(from, Math.min(range.to, length));
  view.dispatch({
    selection: EditorSelection.range(from, to),
    effects: [EditorView.scrollIntoView(from, { y: "center" }), setActive.of({ from, to })],
  });
}
