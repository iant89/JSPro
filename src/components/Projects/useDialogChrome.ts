import { trapTabFocus } from "../../hooks/trapTabFocus";
import { useEffect, useRef } from "react";

/** Escape closes the dialog and focus returns to whatever opened it. */
export function useDialogChrome(onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        trapTabFocus(event);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
}
