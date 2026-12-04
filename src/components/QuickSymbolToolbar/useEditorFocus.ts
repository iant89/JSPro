import { useEffect, useState } from "react";
import type { EditorView } from "@codemirror/view";

/**
 * True while focus is inside the editor. Focus moving between elements of the editor
 * (or onto the toolbar itself) does not count as leaving, so the toolbar doesn't flicker.
 */
export function useEditorFocus(view: EditorView | null): boolean {
  const [focused, setFocused] = useState(() => view?.hasFocus ?? false);

  useEffect(() => {
    if (view === null) {
      setFocused(false);
      return;
    }
    const dom = view.dom;
    setFocused(view.hasFocus);
    const onIn = () => setFocused(true);
    const onOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && (dom.contains(next) || (next instanceof Element && next.closest('[role="toolbar"][aria-label="Quick symbols"]')))) {
        return;
      }
      setFocused(false);
    };
    dom.addEventListener("focusin", onIn);
    dom.addEventListener("focusout", onOut);
    return () => {
      dom.removeEventListener("focusin", onIn);
      dom.removeEventListener("focusout", onOut);
    };
  }, [view]);

  return focused;
}
