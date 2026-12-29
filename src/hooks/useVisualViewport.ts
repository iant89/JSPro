import { useEffect, useLayoutEffect, useState } from "react";
import { KEYBOARD_INSET_THRESHOLD } from "./useHideDockOnKeyboard";

export interface ViewportMetrics {
  width: number;
  /** Height of the area actually visible (shrinks when the virtual keyboard opens). */
  height: number;
  /** How far the visual viewport is scrolled down inside the layout viewport. */
  offsetTop: number;
  /** Estimated height covered by the virtual keyboard (0 when closed or unknown). */
  keyboardInset: number;
}

export function readViewport(win: Window = window): ViewportMetrics {
  const vv = win.visualViewport;
  // Pinch-zoomed (only possible with "Block Pinch-to-Zoom" off): vv shrinks to innerHeight / scale, which is not
  // a keyboard. Report the unzoomed layout so the app does not reflow, and the dock/toolbar do not move.
  const zoomed = vv !== null && vv !== undefined && (vv.scale ?? 1) > 1.01;
  if (vv === null || vv === undefined || zoomed) {
    return { width: win.innerWidth, height: win.innerHeight, offsetTop: 0, keyboardInset: 0 };
  }
  return {
    width: vv.width,
    height: vv.height,
    offsetTop: vv.offsetTop,
    keyboardInset: Math.max(0, Math.round(win.innerHeight - vv.height - vv.offsetTop)),
  };
}

function sameMetrics(a: ViewportMetrics, b: ViewportMetrics): boolean {
  return a.width === b.width && a.height === b.height && a.offsetTop === b.offsetTop && a.keyboardInset === b.keyboardInset;
}

/**
 * Tracks `window.visualViewport` (falling back to `innerHeight`) and publishes
 * `--app-height` and `--app-offset-top` on the document element so the layout
 * always matches the visible area and the top bar stays on screen when the
 * virtual keyboard opens. Listeners are removed on unmount.
 */
export function useVisualViewport(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => readViewport());

  useEffect(() => {
    const update = () => {
      const next = readViewport();
      setMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
    };
    const vv = window.visualViewport ?? null;
    // The page never scrolls sideways; iOS can still pan the layout viewport (caret reveal, drag), which pulls
    // the editor away from the left edge. Snap it back.
    const snapBack = (event: Event) => {
      if (window.scrollX !== 0) window.scrollTo(0, window.scrollY);
      // Elements with overflow-x: hidden are not user-scrollable sideways, so any scrollLeft there is drift.
      const target = event.target;
      if (target instanceof HTMLElement && target.scrollLeft !== 0 && getComputedStyle(target).overflowX === "hidden") {
        target.scrollLeft = 0;
      }
    };
    document.addEventListener("scroll", snapBack, { capture: true, passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    update();
    return () => {
      document.removeEventListener("scroll", snapBack, true);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--app-height", `${metrics.height}px`);
    root.style.setProperty("--app-offset-top", `${metrics.offsetTop}px`);
    root.style.setProperty("--keyboard-inset", `${metrics.keyboardInset}px`);
    // With the keyboard up, the home-indicator inset is under the keyboard; reserving it again leaves a blank gap.
    root.toggleAttribute("data-keyboard-open", metrics.keyboardInset >= KEYBOARD_INSET_THRESHOLD);
  }, [metrics]);

  return metrics;
}
