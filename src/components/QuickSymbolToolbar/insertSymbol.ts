import { indentMore } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { QuickSymbol } from "./symbols";

/** Applies a quick symbol to the editor at the cursor. Returns false if nothing changed. */
export function insertQuickSymbol(view: EditorView, symbol: QuickSymbol): boolean {
  if (symbol.insert === null) {
    // Tab: indent a multi-line/non-empty selection, otherwise insert one indent unit.
    if (view.state.selection.ranges.some((r) => !r.empty)) return indentMore(view);
    view.dispatch(view.state.replaceSelection(view.state.facet(indentUnit)), {
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  }
  view.dispatch(view.state.replaceSelection(symbol.insert), { scrollIntoView: true, userEvent: "input" });
  return true;
}
