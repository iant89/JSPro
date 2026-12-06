import { useEffect, useRef } from "react";
import { layoutActions } from "../app/appStore";
import type { AppStore } from "../app/appStore";

/**
 * Smaller insets are browser chrome (URL bar) resizing, not an on-screen keyboard.
 * Real mobile keyboards are far taller.
 */
export const KEYBOARD_INSET_THRESHOLD = 120;

/**
 * On the mobile layout, collapses the bottom dock when the virtual keyboard opens
 * (a closed -> open edge only). It is not reopened when the keyboard closes, and
 * the user can reopen it while the keyboard is up since only the edge triggers it.
 */
export function useCollapseDockOnKeyboard(store: AppStore, mobile: boolean, keyboardInset: number): void {
  const wasOpen = useRef(false);
  useEffect(() => {
    const isOpen = mobile && keyboardInset >= KEYBOARD_INSET_THRESHOLD;
    if (isOpen && !wasOpen.current && store.getState().layout.dockOpen) {
      layoutActions.patch(store, { dockOpen: false });
    }
    wasOpen.current = isOpen;
  }, [store, mobile, keyboardInset]);
}
