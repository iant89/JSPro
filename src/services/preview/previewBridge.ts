import { installConsole, type ConsoleLike } from "../console/consoleHook";

/**
 * Runs INSIDE the preview iframe, as the first classic script (bundled to an IIFE by the `?iife-text`
 * Vite plugin). It reuses the Console's hook and serializer, so values reach the Console tab as
 * structured data. The token (`window.__jsproPreviewToken`) is set by the srcdoc just before this
 * script. The frame has an opaque origin, so the host checks `event.source` plus this token; the
 * token only identifies the render (it is not a secret: the previewed code can read it).
 * Imports are limited to the console hook and serializer.
 */

declare global {
  interface Window {
    __jsproPreviewToken?: string;
  }
}

const token = window.__jsproPreviewToken ?? "";
let seq = 0;
const send = (message: Record<string, unknown>): void => {
  try {
    parent.postMessage({ source: "jspro-preview", renderToken: token, id: `pv${seq++}`, ...message }, "*");
  } catch {
    // The host is gone; nothing to report to.
  }
};

installConsole(console as unknown as ConsoleLike, {
  idPrefix: token,
  emit: (entry) => send({ type: "previewConsole", entry }),
});

const describe = (value: unknown, fallback: string): string => {
  if (value === null || value === undefined) return fallback;
  try {
    return typeof value === "object" ? JSON.stringify(value) : String(value);
  } catch {
    return fallback;
  }
};

const reportError = (kind: "exception" | "unhandled-rejection", value: unknown, fallbackMessage: string): void => {
  const error = value instanceof Error ? value : null;
  send({
    type: "previewError",
    error: {
      kind,
      name: error?.name ?? (kind === "exception" ? "Error" : "UnhandledRejection"),
      message: error?.message ?? describe(value, fallbackMessage),
      ...(error?.stack ? { stack: error.stack } : {}),
    },
  });
};

// Capturing, so a failed <script>/<link> load (an element error, which does not bubble) is reported too.
window.addEventListener(
  "error",
  (event) => {
    const target = event.target;
    if (target instanceof Element) {
      const what = target.getAttribute("src") ?? target.getAttribute("href") ?? target.tagName.toLowerCase();
      reportError("exception", null, `Failed to load ${what}`);
      return;
    }
    reportError("exception", event.error, event.message || "Script error");
  },
  true,
);
window.addEventListener("unhandledrejection", (event) => {
  reportError("unhandled-rejection", event.reason, "Unhandled promise rejection");
});
window.addEventListener("load", () => send({ type: "previewLoaded" }));
