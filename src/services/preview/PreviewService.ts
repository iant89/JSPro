import { consoleActions, previewActions, type AppStore } from "../../app/appStore";
import { asRunId } from "../../types/ids";
import type { ConsoleEntry, RuntimeError } from "../../types/execution";
import { isPreviewToHostMessage } from "../../types/protocol/preview";
import type { TranspileResult, VirtualFile } from "../../types/protocol";
import { assembleSrcdoc, prepareHtml, PREVIEW_ENTRY_PATH } from "./previewDocument";

export const PREVIEW_HTML_PATH = "index.html";
/** Appends from the frame are coalesced like the run console's (FLUSH_MS in consoleBridge). */
export const PREVIEW_FLUSH_MS = 50;
/** Debounce for auto-refresh after an edit. */
export const PREVIEW_REFRESH_DEBOUNCE_MS = 500;
/** Errors from one render beyond this are dropped (a loop throwing on every frame must not flood the Console). */
export const MAX_ERRORS_PER_RENDER = 200;

export interface PreviewCompiler {
  transpile(files: VirtualFile[], entryPath: string): Promise<TranspileResult>;
}

export interface PreviewServiceOptions {
  store: AppStore;
  compiler: PreviewCompiler;
  /** Current project files with their live (possibly unsaved) content. */
  getFiles: () => VirtualFile[];
  /** The console bridge as a classic script (previewBridge.ts?iife-text). */
  bridgeSource: string;
  debounceMs?: number;
  now?: () => number;
}

function messageEntry(
  token: string,
  id: string,
  level: ConsoleEntry["level"],
  text: string,
  now: number,
  label?: string,
): ConsoleEntry {
  return {
    id,
    runId: asRunId(token),
    origin: "preview",
    level,
    args: [{ type: "string", value: text }],
    depth: 0,
    timestamp: now,
    ...(label !== undefined ? { label } : {}),
  };
}

const isEntryShaped = (v: unknown): boolean => {
  if (typeof v !== "object" || v === null) return false;
  const e = v as { id?: unknown; level?: unknown; args?: unknown; depth?: unknown };
  return typeof e.id === "string" && typeof e.level === "string" && Array.isArray(e.args) && typeof e.depth === "number";
};

/**
 * Renders the project's `index.html` into a sandboxed iframe (the iframe element itself is owned by
 * PreviewPanel and attached with `attachFrame`). Every render gets a new token; the frame's console
 * and error messages are accepted only from that frame and that token, then appended to the Console
 * with origin "preview". The preview runs the user's code in the page's own opaque-origin sandbox;
 * this is isolation from the app, not protection from what the code does (network, popups blocked).
 */
export class PreviewService {
  private readonly store: AppStore;
  private readonly now: () => number;
  private frame: HTMLIFrameElement | null = null;
  private token: string | null = null;
  private generation = 0;
  private renderNo = 0;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private buffer: ConsoleEntry[] = [];
  private errorCount = 0;
  private errorNotice = false;
  private readonly onMessage = (event: MessageEvent) => this.handleMessage(event);

  constructor(private readonly options: PreviewServiceOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
    window.addEventListener("message", this.onMessage);
  }

  /** The iframe PreviewPanel renders (null when it unmounts). Messages from any other window are ignored. */
  attachFrame(frame: HTMLIFrameElement | null): void {
    this.frame = frame;
  }

  /** True when a project file would be rendered. */
  hasIndex(): boolean {
    return this.options.getFiles().some((f) => f.path === PREVIEW_HTML_PATH);
  }

  /** Renders now. A newer call supersedes an older one that is still compiling. */
  async refresh(): Promise<void> {
    this.cancelScheduled();
    const generation = ++this.generation;
    const files = this.options.getFiles();
    if (!files.some((f) => f.path === PREVIEW_HTML_PATH)) {
      this.dropFrameState();
      previewActions.noIndex(this.store);
      return;
    }
    previewActions.building(this.store);
    try {
      const html = files.find((f) => f.path === PREVIEW_HTML_PATH)?.content ?? "";
      const prepared = prepareHtml(html, PREVIEW_HTML_PATH, files);
      const result = await this.options.compiler.transpile([...files, ...prepared.extraFiles], PREVIEW_ENTRY_PATH);
      if (generation !== this.generation) return; // a newer refresh took over
      const token = `pv${++this.renderNo}`;
      const { srcdoc, warnings } = assembleSrcdoc(prepared, result.modules, {
        token,
        bridgeSource: this.options.bridgeSource,
      });

      // From here the old frame's output is stale: drop what it had buffered.
      this.dropFrameState();
      if (!this.store.getState().settings.preserveConsoleBetweenRuns) consoleActions.clearOrigin(this.store, "preview");
      const t = this.now();
      const notes: ConsoleEntry[] = warnings.map((w, i) => messageEntry(token, `${token}:w${i}`, "warn", `Preview: ${w}`, t));
      const byId = new Map(files.map((f) => [f.fileId, f.path]));
      result.diagnostics
        .filter((d) => d.category === "error")
        .forEach((d, i) =>
          notes.push(
            messageEntry(token, `${token}:d${i}`, "error", `${byId.get(d.fileId) ?? "file"}: ${d.message}`, t, "Transpile error"),
          ),
        );
      consoleActions.append(this.store, notes);
      this.token = token;
      previewActions.ready(this.store, srcdoc, token, PREVIEW_HTML_PATH);
    } catch (err) {
      if (generation !== this.generation) return;
      this.dropFrameState();
      previewActions.fail(
        this.store,
        err instanceof Error ? err.message : "The preview could not be built.",
      );
    }
  }

  /** Called on project edits. Refreshes after a pause when auto-refresh is on; otherwise marks the preview out of date. */
  filesChanged(): void {
    const state = this.store.getState();
    if (!state.layout.previewOpen) return;
    const { status } = state.preview;
    if (status === "idle") return;
    if (status === "no-index" || state.settings.previewAutoRefresh) {
      this.cancelScheduled();
      this.refreshTimer = setTimeout(() => void this.refresh(), this.options.debounceMs ?? PREVIEW_REFRESH_DEBOUNCE_MS);
    } else {
      previewActions.markStale(this.store);
    }
  }

  /** The panel was closed: nothing renders in the background, and reopening starts clean. */
  close(): void {
    this.cancelScheduled();
    this.generation++;
    this.dropFrameState();
    previewActions.reset(this.store);
  }

  dispose(): void {
    this.cancelScheduled();
    this.generation++;
    this.dropFrameState();
    window.removeEventListener("message", this.onMessage);
    this.frame = null;
  }

  /** Exposed for tests; wired to window `message`. */
  handleMessage(event: MessageEvent): void {
    if (this.token === null || this.frame === null || event.source !== this.frame.contentWindow) return;
    const data: unknown = event.data;
    if (!isPreviewToHostMessage(data) || data.renderToken !== this.token) return;
    const token = this.token;
    if (data.type === "previewConsole") {
      const entry = data.entry as unknown;
      if (!isEntryShaped(entry)) return;
      const body = entry as Omit<ConsoleEntry, "runId" | "origin">;
      if (body.level === "clear") {
        this.buffer = [];
        consoleActions.clearOrigin(this.store, "preview");
        return;
      }
      this.push({ ...body, runId: asRunId(token), origin: "preview" });
    } else if (data.type === "previewError") {
      if (this.errorCount >= MAX_ERRORS_PER_RENDER) {
        if (!this.errorNotice) {
          this.errorNotice = true;
          this.push(messageEntry(token, `${token}:errlimit`, "warn", `Preview error limit reached (${MAX_ERRORS_PER_RENDER}). Further errors from this render are not shown.`, this.now()));
        }
        return;
      }
      const error: RuntimeError = data.error;
      this.push({
        id: `${token}:e${this.errorCount++}`,
        runId: asRunId(token),
        origin: "preview",
        level: "error",
        args: [{ type: "error", name: String(error.name), message: String(error.message), ...(typeof error.stack === "string" ? { stack: error.stack } : {}) }],
        ...(error.kind === "unhandled-rejection" ? { label: "Uncaught (in promise)" } : {}),
        depth: 0,
        timestamp: this.now(),
      });
    }
  }

  private push(entry: ConsoleEntry): void {
    this.buffer.push(entry);
    this.flushTimer ??= setTimeout(() => this.flush(), PREVIEW_FLUSH_MS);
  }

  private flush(): void {
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (this.buffer.length === 0) return;
    const batch = this.buffer;
    this.buffer = [];
    consoleActions.append(this.store, batch);
  }

  private dropFrameState(): void {
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.buffer = [];
    this.token = null;
    this.errorCount = 0;
    this.errorNotice = false;
  }

  private cancelScheduled(): void {
    if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }
}
