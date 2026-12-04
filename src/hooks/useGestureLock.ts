import { useEffect } from "react";

/**
 * Prevents iOS Safari pinch-to-zoom by cancelling `gesturestart` (a WebKit-only
 * event). Controlled by the "Block Pinch-to-Zoom" setting; when `enabled` flips
 * to false the listener is removed immediately.
 */
export function useGestureLock(enabled: boolean, target: Document = document): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const prevent = (event: Event) => {
      event.preventDefault();
    };
    target.addEventListener("gesturestart", prevent, { passive: false });
    return () => {
      target.removeEventListener("gesturestart", prevent);
    };
  }, [enabled, target]);
}
