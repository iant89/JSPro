import { useEffect, useState } from "react";
import type { AppStore } from "../app/appStore";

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
 *
 * While hidden, a change to the dock's open state or tab, or a run starting, is a
 * request to see the dock (Run, Analyze, Record & Trace, menu entries). The focused
 * editable element is blurred then, which dismisses the keyboard and brings the dock
 * back. This cannot loop because this hook never writes those values. (iOS Safari
 * buttons do not take focus, so a tap on Run alone would not release the editor.)
 */
export function useHideDockOnKeyboard(store: AppStore, mobile: boolean, keyboardInset: number): boolean {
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

  const hidden = mobile && keyboardInset >= KEYBOARD_INSET_THRESHOLD && editableFocus === "editor";

  useEffect(() => {
    if (!hidden) return;
    const snapshot = () => {
      const { layout, execution } = store.getState();
      return { open: layout.dockOpen, tab: layout.dockTab, starting: execution.status === "Starting" };
    };
    let last = snapshot();
    return store.subscribe(() => {
      const next = snapshot();
      const requested = next.open !== last.open || next.tab !== last.tab || (next.starting && !last.starting);
      last = next;
      if (requested && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }, [store, hidden]);

  return hidden;
}

function classify(el: Element | null): "none" | "editor" | "dock" {
  if (!isEditableElement(el)) return "none";
  return isInsideDock(el) ? "dock" : "editor";
}
