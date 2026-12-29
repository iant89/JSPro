import { useEffect } from "react";

/** The viewport meta shipped in index.html. Pinch is blocked. */
export const VIEWPORT_BLOCKED =
  "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover";
/** Used only while "Block Pinch-to-Zoom" is off. Double-tap zoom stays off via touch-action. */
export const VIEWPORT_PINCH_ALLOWED =
  "width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes, viewport-fit=cover";

/**
 * Controls pinch-to-zoom from the "Block Pinch-to-Zoom" setting.
 *
 * Blocked: cancels `gesturestart` (WebKit-only) and keeps the locked viewport meta.
 * Unblocked: removes the listener, relaxes the viewport meta (iOS honours
 * maximum-scale/user-scalable at runtime), and sets `data-pinch-zoom="allowed"` on
 * <html> so global.css lifts the pan-only `touch-action` limits that also stop
 * pinch. Double-tap zoom stays off (`touch-action: manipulation`). Fully reverted
 * on re-enable and unmount.
 */
export function useGestureLock(enabled: boolean, target: Document = document): void {
  useEffect(() => {
    if (enabled) {
      const prevent = (event: Event) => {
        event.preventDefault();
      };
      target.addEventListener("gesturestart", prevent, { passive: false });
      return () => {
        target.removeEventListener("gesturestart", prevent);
      };
    }
    const meta = target.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const root = target.documentElement;
    meta?.setAttribute("content", VIEWPORT_PINCH_ALLOWED);
    root.setAttribute("data-pinch-zoom", "allowed");
    return () => {
      meta?.setAttribute("content", VIEWPORT_BLOCKED);
      root.removeAttribute("data-pinch-zoom");
    };
  }, [enabled, target]);
}
