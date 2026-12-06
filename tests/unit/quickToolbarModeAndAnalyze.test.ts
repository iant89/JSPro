import { describe, expect, it, vi } from "vitest";
import { createAppStore, diagnosticsActions, type AppStore } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import { DiagnosticService, type DiagnosticsCompiler } from "../../src/services/diagnostics/DiagnosticService";

function setup(diagnostics?: DiagnosticService) {
  const store = createAppStore();
  const registry = new CommandRegistry({ store, diagnostics });
  registerCoreCommands(registry);
  return { store, registry };
}

function fakeDiagnostics(store: AppStore, compiler?: Partial<DiagnosticsCompiler>) {
  const results: unknown[] = [];
  const service = new DiagnosticService({
    compiler: {
      syncFiles: async () => {},
      analyze: async (version) => ({ version, diagnostics: [], statements: [], durationMs: 1 }),
      ...compiler,
    },
    getFiles: () => [{ fileId: "a" as never, path: "a.ts", content: "let x = 1;" }],
    getDebounceMs: () => 0,
    onStart: () => diagnosticsActions.setAnalyzing(store),
    onResult: (r) => results.push(r),
    onError: () => {},
  });
  return { service, results };
}

describe("view.toggleQuickToolbarMode", () => {
  it("flips the quickToolbarMode setting in both directions", async () => {
    const { store, registry } = setup();
    expect(store.getState().settings.quickToolbarMode).toBe("symbols");
    await registry.execute("view.toggleQuickToolbarMode");
    expect(store.getState().settings.quickToolbarMode).toBe("navigation");
    await registry.execute("view.toggleQuickToolbarMode");
    expect(store.getState().settings.quickToolbarMode).toBe("symbols");
  });

  it("titles the menu entry with the mode it switches to", async () => {
    const { store, registry } = setup();
    expect(registry.titleOf("view.toggleQuickToolbarMode")).toBe("Switch Quick Toolbar to Navigation Keys");
    await registry.execute("view.toggleQuickToolbarMode");
    expect(store.getState().settings.quickToolbarMode).toBe("navigation");
    expect(registry.titleOf("view.toggleQuickToolbarMode")).toBe("Switch Quick Toolbar to Symbols");
  });

  it("appears in the View menu next to the toolbar visibility toggle", () => {
    const { registry } = setup();
    const view = buildMenuModel(registry).find((m) => m.category === "View")!;
    const ids = flattenMenuItems(view.entries).map((i) => i.id);
    expect(ids.indexOf("view.toggleQuickToolbarMode")).toBe(ids.indexOf("view.toggleQuickSymbolToolbar") + 1);
  });
});

describe("run.analyze (Analyze Code)", () => {
  it("is disabled when diagnostics are not wired", () => {
    const { registry } = setup();
    expect(registry.isEnabled("run.analyze")).toBe(false);
  });

  it("is listed in the Run menu", () => {
    const { registry } = setup();
    const run = buildMenuModel(registry).find((m) => m.category === "Debug")!;
    expect(flattenMenuItems(run.entries).map((i) => i.title)).toContain("Analyze Code");
  });

  it("is disabled while an analysis is already running", () => {
    const store = createAppStore();
    const { service } = fakeDiagnostics(store);
    const registry = new CommandRegistry({ store, diagnostics: service });
    registerCoreCommands(registry);
    expect(registry.isEnabled("run.analyze")).toBe(true);
    diagnosticsActions.setAnalyzing(store);
    expect(registry.isEnabled("run.analyze")).toBe(false);
    service.dispose();
  });

  it("shows the Problems tab and runs one analysis immediately, without the debounce", async () => {
    const analyze = vi.fn(async (version: number) => ({ version, diagnostics: [], statements: [], durationMs: 1 }));
    const store = createAppStore();
    const { service, results } = fakeDiagnostics(store, { analyze });
    const registry = new CommandRegistry({ store, diagnostics: service });
    registerCoreCommands(registry);
    store.setState((s) => ({ ...s, layout: { ...s.layout, dockOpen: false, dockTab: "console" } }));
    await expect(registry.execute("run.analyze")).resolves.toBe(true);
    expect(store.getState().layout).toMatchObject({ dockOpen: true, dockTab: "problems" });
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    service.dispose();
  });
});
