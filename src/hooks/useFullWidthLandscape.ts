import { useEffect } from "react";

/**
 * Mirrors the "Full-width landscape" setting onto `<html data-full-width-landscape>`. global.css zeroes
 * the left/right safe-area insets in landscape when it is "true".
 */
export function useFullWidthLandscape(enabled: boolean, root: HTMLElement = document.documentElement): void {
  useEffect(() => {
    root.dataset.fullWidthLandscape = enabled ? "true" : "false";
  }, [enabled, root]);
}
