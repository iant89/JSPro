import { trapTabFocus } from "./trapTabFocus";
import { useEffect, useRef, type RefObject } from "react";

/**
 * Modal focus handling shared by the slide-over Drawer and the Settings dialog: focus moves into the panel on
 * mount, Escape calls `onClose`, and focus returns to the opener on unmount unless a command already moved it elsewhere.
 */
export function useDialogFocus(onClose: () => void): RefObject<HTMLDivElement | null> {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    panel?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        trapTabFocus(event);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Do not steal focus back if a command run from the dialog already moved it elsewhere.
      const active = document.activeElement;
      const focusMoved = active !== null && active !== document.body && active !== panel && !panel?.contains(active);
      if (!focusMoved && opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return panelRef;
}
