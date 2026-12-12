import { useEffect, useState } from "react";

/**
 * Smaller insets are browser chrome (URL bar) resizing, not an on-screen keyboard.
 * Real mobile keyboards are far taller.
 */
export const KEYBOARD_INSET_THRESHOLD = 120;

/** Marks the dock root so focus inside it can be recognised. */
export const DOCK_ROOT_ATTRIBUTE = "data-bottom-dock";

export function isEditableElement(el: Element | null): boolean {
  if (el === null) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const nonText = ["button", "checkbox", "radio", "submit", "reset", "file", "range", "color", "image"];
    return !nonText.includes(el.type) && !el.readOnly && !el.disabled;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

export function isInsideDock(el: Element | null): boolean {
  return el?.closest(`[${DOCK_ROOT_ATTRIBUTE}]`) != null;
}

/**
 * True while the bottom dock should be hidden so the editor gets the space:
 * mobile layout, an on-screen keyboard (visualViewport inset >= 120px) and an
 * editable element focused outside the dock. Focus inside the dock (the console
 * input) keeps it visible. Nothing is written to the store, so the dock's
 * open/closed state, tab and height are exactly as before when the keyboard closes.
 */
export function useHideDockOnKeyboard(mobile: boolean, keyboardInset: number): boolean {
  const [editableFocus, setEditableFocus] = useState<"none" | "editor" | "dock">(() => classify(document.activeElement));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // focusout fires before the next focusin when focus moves between fields; reading
    // activeElement on a later tick avoids a hide/show flicker in between.
    const sync = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => setEditableFocus(classify(document.activeElement)), 0);
    };
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", sync);
    sync();
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", sync);
    };
  }, []);

  return mobile && keyboardInset >= KEYBOARD_INSET_THRESHOLD && editableFocus === "editor";
}

function classify(el: Element | null): "none" | "editor" | "dock" {
  if (!isEditableElement(el)) return "none";
  return isInsideDock(el) ? "dock" : "editor";
}
