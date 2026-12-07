import { fileBytes } from "./ProjectExporter";
import { USERSCRIPT_MIME } from "./UserscriptExporter";

/** How long the Blob URL of an opened tab stays valid. Safari may still be loading after `open` returns. */
export const REVOKE_AFTER_MS = 60_000;

type OpenFn = (url: string, target: string) => Window | null;

let current: { url: string; timer: ReturnType<typeof setTimeout> } | null = null;

function revokeCurrent(): void {
  if (current === null) return;
  clearTimeout(current.timer);
  URL.revokeObjectURL(current.url);
  current = null;
  window.removeEventListener("pagehide", revokeCurrent);
}

/**
 * Opens `source` as text in a new tab through a Blob URL. Must be called synchronously inside the
 * user's click (no `await` before it). Returns false when the browser blocked the popup.
 * The URL is revoked after 60 s, on the next open, or on `pagehide`, whichever comes first.
 * `noopener` is not passed because it makes `window.open` return null even on success.
 */
export function openSourceInNewTab(source: string, open: OpenFn = (u, t) => window.open(u, t)): boolean {
  revokeCurrent();
  const url = URL.createObjectURL(new Blob([fileBytes(source)], { type: USERSCRIPT_MIME }));
  const win = open(url, "_blank");
  if (win === null) {
    URL.revokeObjectURL(url);
    return false;
  }
  try {
    win.opener = null;
  } catch {
    // Cross-origin hardening may refuse the write; the tab is open either way.
  }
  current = { url, timer: setTimeout(revokeCurrent, REVOKE_AFTER_MS) };
  window.addEventListener("pagehide", revokeCurrent);
  return true;
}

/** Test hook: revokes whatever is still pending. */
export function revokePendingTabUrl(): void {
  revokeCurrent();
}
