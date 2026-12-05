import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { indexHtmlTemplate } from "../../src/app/previewCommands";
import { PreviewPanel, PREVIEW_SANDBOX } from "../../src/components/PreviewPanel/PreviewPanel";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { render } from "@testing-library/react";
import { transpileProject } from "../../src/services/diagnostics/transpile";
import {
  MAX_ERRORS_PER_RENDER,
  PREVIEW_FLUSH_MS,
  PREVIEW_REFRESH_DEBOUNCE_MS,
  PreviewService,
  type PreviewCompiler,
} from "../../src/services/preview/PreviewService";
import { createWorkspaceServices } from "../../src/services/files/workspaceServices";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import type { VirtualFile } from "../../src/types/protocol";
import bridgeSource from "../../src/services/preview/previewBridge.ts?iife-text";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });
const compiler: PreviewCompiler = {
  transpile: async (files, entry) => ({ type: "transpileResult", id: "t" as never, ...transpileProject(files, entry) }),
};

const HTML = `<!doctype html><body><script type="module" src="main.js"></script></body>`;

function setup(files: VirtualFile[]) {
  const store = createAppStore();
  const current = { files };
  const service = new PreviewService({ store, compiler, getFiles: () => current.files, bridgeSource: "/*b*/" });
  return { store, service, current };
}

/** An iframe-like frame whose contentWindow is a stand-in we control. */
function fakeFrame(): { frame: HTMLIFrameElement; win: Window } {
  const win = {} as Window;
  return { frame: { contentWindow: win } as unknown as HTMLIFrameElement, win };
}

function consoleMessage(token: string, text: string, id = "m1") {
  return {
    source: "jspro-preview",
    renderToken: token,
    id: "pv0",
    type: "previewConsole",
    entry: { id, level: "log", args: [{ type: "string", value: text }], depth: 0, timestamp: 1 },
  };
}

describe("PreviewService", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports no index.html without building anything", async () => {
    const { store, service } = setup([f("main.js", "")]);
    await service.refresh();
    expect(store.getState().preview.status).toBe("no-index");
    expect(store.getState().preview.srcdoc).toBeNull();
    service.dispose();
  });

  it("renders index.html into a srcdoc with a fresh token each time", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", "console.log(1)")]);
    await service.refresh();
    const first = store.getState().preview;
    expect(first.status).toBe("ready");
    expect(first.srcdoc).toContain("__jsproPreviewToken");
    await service.refresh();
    const second = store.getState().preview;
    expect(second.token).not.toBe(first.token);
    expect(second.renderCount).toBe(2);
    service.dispose();
  });

  it("accepts console and error messages only from the attached frame with the current token", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", "")]);
    const { frame, win } = fakeFrame();
    service.attachFrame(frame);
    await service.refresh();
    const token = store.getState().preview.token as string;
    const post = (source: unknown, data: unknown) => service.handleMessage({ source, data } as unknown as MessageEvent);

    post(win, consoleMessage("stale-token", "old"));
    post({}, consoleMessage(token, "wrong window"));
    post(win, consoleMessage(token, "hello"));
    post(win, { source: "jspro-preview", renderToken: token, id: "e", type: "previewError", error: { kind: "exception", name: "TypeError", message: "boom" } });
    act(() => void vi.advanceTimersByTime(PREVIEW_FLUSH_MS));

    const entries = store.getState().console.entries;
    expect(entries.map((e) => e.origin)).toEqual(["preview", "preview"]);
    expect(entries[0]?.args).toEqual([{ type: "string", value: "hello" }]);
    expect(entries[1]).toMatchObject({ level: "error", args: [{ type: "error", name: "TypeError", message: "boom" }] });
    expect(store.getState().console.errorCount).toBe(1);
    service.dispose();
  });

  it("ignores malformed entries and caps errors per render", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", "")]);
    const { frame, win } = fakeFrame();
    service.attachFrame(frame);
    await service.refresh();
    const token = store.getState().preview.token as string;
    const post = (data: unknown) => service.handleMessage({ source: win, data } as unknown as MessageEvent);
    post({ ...consoleMessage(token, "x"), entry: { id: 1 } });
    for (let i = 0; i < MAX_ERRORS_PER_RENDER + 20; i++) {
      post({ source: "jspro-preview", renderToken: token, id: "e", type: "previewError", error: { kind: "exception", name: "E", message: String(i) } });
    }
    act(() => void vi.advanceTimersByTime(PREVIEW_FLUSH_MS));
    const { entries } = store.getState().console;
    expect(entries).toHaveLength(MAX_ERRORS_PER_RENDER + 1);
    expect(entries[entries.length - 1]?.level).toBe("warn");
    service.dispose();
  });

  it("a new render clears the preview's earlier output but not the run's, unless the Console is preserved", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", "")]);
    const { frame, win } = fakeFrame();
    service.attachFrame(frame);
    store.setState((s) => ({
      ...s,
      console: {
        ...s.console,
        entries: [{ id: "r", runId: "run1" as never, origin: "execution", level: "log", args: [], depth: 0, timestamp: 0 }],
      },
    }));
    await service.refresh();
    service.handleMessage({ source: win, data: consoleMessage(store.getState().preview.token as string, "a") } as unknown as MessageEvent);
    act(() => void vi.advanceTimersByTime(PREVIEW_FLUSH_MS));
    expect(store.getState().console.entries.map((e) => e.origin)).toEqual(["execution", "preview"]);
    await service.refresh();
    expect(store.getState().console.entries.map((e) => e.origin)).toEqual(["execution"]);

    settingsActions.patch(store, { preserveConsoleBetweenRuns: true });
    service.handleMessage({ source: win, data: consoleMessage(store.getState().preview.token as string, "b") } as unknown as MessageEvent);
    act(() => void vi.advanceTimersByTime(PREVIEW_FLUSH_MS));
    await service.refresh();
    expect(store.getState().console.entries.map((e) => e.origin)).toEqual(["execution", "preview"]);
    service.dispose();
  });

  it("reports project-level problems in the Console: unresolved imports and syntax errors", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", `import "./nope.js";\nlet = ;`)]);
    await service.refresh();
    const text = store.getState().console.entries.map((e) => JSON.stringify(e.args));
    expect(text.some((t) => t.includes("Cannot find module"))).toBe(true);
    expect(store.getState().console.entries.some((e) => e.level === "error" && e.label === "Transpile error")).toBe(true);
    service.dispose();
  });

  it("fails visibly when the document is too large", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", `export const x = "${"a".repeat(9_000_000)}";`)]);
    await service.refresh();
    expect(store.getState().preview.status).toBe("error");
    expect(store.getState().preview.error).toContain("limit");
    service.dispose();
  });

  it("auto-refreshes after a pause when on, and marks the preview out of date when off", async () => {
    const { store, service, current } = setup([f("index.html", HTML), f("main.js", "")]);
    store.setState((s) => ({ ...s, layout: { ...s.layout, previewOpen: true } }));
    await service.refresh();
    const before = store.getState().preview.renderCount;

    service.filesChanged();
    service.filesChanged();
    await vi.advanceTimersByTimeAsync(PREVIEW_REFRESH_DEBOUNCE_MS);
    expect(store.getState().preview.renderCount).toBe(before + 1);

    settingsActions.patch(store, { previewAutoRefresh: false });
    current.files = [...current.files, f("x.js", "")];
    service.filesChanged();
    await vi.advanceTimersByTimeAsync(PREVIEW_REFRESH_DEBOUNCE_MS * 2);
    expect(store.getState().preview.renderCount).toBe(before + 1);
    expect(store.getState().preview.stale).toBe(true);
    service.dispose();
  });

  it("close() drops the document so reopening renders fresh", async () => {
    const { store, service } = setup([f("index.html", HTML), f("main.js", "")]);
    await service.refresh();
    service.close();
    expect(store.getState().preview.status).toBe("idle");
    expect(store.getState().preview.srcdoc).toBeNull();
    service.dispose();
  });
});

describe("index.html template", () => {
  it("links the main script and stylesheet only when they exist", () => {
    expect(indexHtmlTemplate([])).not.toContain("<script");
    const t = indexHtmlTemplate(["main.ts", "style.css"]);
    expect(t).toContain('<script type="module" src="main.ts">');
    expect(t).toContain('<link rel="stylesheet" href="style.css"');
  });
});

describe("console bridge bundle", () => {
  it("is one self-contained classic script", () => {
    expect(bridgeSource.length).toBeGreaterThan(500);
    expect(bridgeSource).not.toMatch(/\bimport\s*[{("']|\bexport\s/);
    expect(bridgeSource).toContain("jspro-preview");
    expect(bridgeSource.toLowerCase()).not.toContain("</script");
  });
});

describe("PreviewPanel", () => {
  async function renderPanel(files: VirtualFile[]) {
    vi.useRealTimers();
    const store = createAppStore();
    const workspace = createWorkspaceServices(store, { db: new IndexedDBService({ name: `jspro-pv-${Math.random()}` }) });
    const service = new PreviewService({ store, compiler, getFiles: () => files, bridgeSource: "/*b*/" });
    const commands = new CommandRegistry({ store, workspace, preview: service });
    registerCoreCommands(commands);
    store.setState((s) => ({ ...s, layout: { ...s.layout, previewOpen: true } }));
    render(
      <AppServicesProvider value={{ store, commands, workspace, preview: service }}>
        <PreviewPanel />
      </AppServicesProvider>,
    );
    return { store, service, commands };
  }

  it("shows a sandboxed iframe once rendered, without same-origin", async () => {
    const { service } = await renderPanel([f("index.html", HTML), f("main.js", "")]);
    await act(() => service.refresh());
    const frame = screen.getByTitle("Live preview");
    expect(frame.getAttribute("sandbox")).toBe(PREVIEW_SANDBOX);
    expect(PREVIEW_SANDBOX).not.toContain("allow-same-origin");
    service.dispose();
  });

  it("offers one-tap Create index.html when there is none", async () => {
    const { service, store } = await renderPanel([f("main.js", "")]);
    await act(() => service.refresh());
    expect(screen.getByText(/no index\.html/i)).toBeInTheDocument();
    const create = screen.getByRole("button", { name: "Create index.html" });
    expect(create).toBeEnabled();
    expect(store.getState().preview.status).toBe("no-index");
    service.dispose();
  });

  it("toggles auto-refresh and exposes the state", async () => {
    const user = userEvent.setup();
    const { service, store } = await renderPanel([f("index.html", HTML), f("main.js", "")]);
    const toggle = screen.getByRole("button", { name: "Auto-refresh" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    await user.click(toggle);
    expect(store.getState().settings.previewAutoRefresh).toBe(false);
    expect(within(toggle.parentElement as HTMLElement).getByRole("button", { name: "Auto-refresh" })).toHaveAttribute("aria-pressed", "false");
    service.dispose();
  });
});
