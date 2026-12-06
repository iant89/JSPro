import type { Store } from "../createStore";

export type PreviewStatus = "idle" | "building" | "ready" | "no-index" | "error";

/** State of the live preview. Filled by PreviewService; PreviewPanel reads it. */
export interface PreviewSlice {
  status: PreviewStatus;
  /** Document for the sandboxed iframe; non-null only while status is "ready". */
  srcdoc: string | null;
  /** Token of the render that produced `srcdoc`. Messages from the frame must carry it. */
  token: string | null;
  /** Renders completed since startup. */
  renderCount: number;
  /** Why status is "error". */
  error: string | null;
  /** Project path of the HTML file rendered (or "index.html" when missing). */
  htmlPath: string | null;
  /** Project files changed after the last render and auto-refresh did not catch up yet. */
  stale: boolean;
}

export function createPreviewSlice(): PreviewSlice {
  return { status: "idle", srcdoc: null, token: null, renderCount: 0, error: null, htmlPath: null, stale: false };
}

type HasPreview = { preview: PreviewSlice };

export const previewActions = {
  building: <S extends HasPreview>(store: Store<S>) =>
    store.setState((s) => ({ ...s, preview: { ...s.preview, status: "building", error: null } })),
  ready: <S extends HasPreview>(store: Store<S>, srcdoc: string, token: string, htmlPath: string) =>
    store.setState((s) => ({
      ...s,
      preview: {
        status: "ready",
        srcdoc,
        token,
        renderCount: s.preview.renderCount + 1,
        error: null,
        htmlPath,
        stale: false,
      },
    })),
  noIndex: <S extends HasPreview>(store: Store<S>) =>
    store.setState((s) => ({
      ...s,
      preview: { ...createPreviewSlice(), status: "no-index", renderCount: s.preview.renderCount, htmlPath: "index.html" },
    })),
  fail: <S extends HasPreview>(store: Store<S>, message: string) =>
    store.setState((s) => ({
      ...s,
      preview: { ...createPreviewSlice(), status: "error", error: message, renderCount: s.preview.renderCount },
    })),
  markStale: <S extends HasPreview>(store: Store<S>) =>
    store.setState((s) =>
      s.preview.status !== "ready" || s.preview.stale ? s : { ...s, preview: { ...s.preview, stale: true } },
    ),
  /** The panel closed: drop the document so reopening renders fresh instead of replaying old output. */
  reset: <S extends HasPreview>(store: Store<S>) =>
    store.setState((s) =>
      s.preview.status === "idle" ? s : { ...s, preview: { ...createPreviewSlice(), renderCount: s.preview.renderCount } },
    ),
} as const;
