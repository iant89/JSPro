import type { EditorView } from "@codemirror/view";

/**
 * Hides the on-screen keyboard without leaving the editor: `inputmode="none"` on a focused editable
 * keeps focus and the caret (so the quick toolbar stays up) but the browser stops showing the keyboard.
 */
let suppressed = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

export function subscribeSoftKeyboard(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isSoftKeyboardSuppressed(): boolean {
  return suppressed;
}

export function hideSoftKeyboard(view: EditorView): void {
  view.contentDOM.setAttribute("inputmode", "none");
  suppressed = true;
  emit();
  // Some browsers only drop the keyboard once the element is re-focused with the new mode.
  if (!view.hasFocus) view.focus();
}

/** Restores normal input and brings the keyboard back. Must run inside a tap (iOS needs the gesture). */
export function showSoftKeyboard(view: EditorView): void {
  view.contentDOM.removeAttribute("inputmode");
  suppressed = false;
  emit();
  view.contentDOM.blur();
  view.focus();
}

/** Forget the suppression (focus left the editor, or the view went away) so the next focus opens the keyboard. */
export function resetSoftKeyboard(view: EditorView | null): void {
  view?.contentDOM.removeAttribute("inputmode");
  if (suppressed) {
    suppressed = false;
    emit();
  }
}
