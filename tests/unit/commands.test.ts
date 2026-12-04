import { describe, expect, it, vi } from "vitest";
import { createAppStore } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";

function setup() {
  const store = createAppStore();
  const registry = new CommandRegistry({ store });
  return { store, registry };
}

describe("CommandRegistry", () => {
  it("executes a registered command with the shared context", async () => {
    const { store, registry } = setup();
    const run = vi.fn();
    registry.register({ id: "test.run", title: "Run", category: "Debug", run });
    await expect(registry.execute("test.run")).resolves.toBe(true);
    expect(run).toHaveBeenCalledWith({ store });
  });

  it("refuses duplicate ids", () => {
    const { registry } = setup();
    registry.register({ id: "dup", title: "A", category: "Help", run: () => {} });
    expect(() => registry.register({ id: "dup", title: "B", category: "Help", run: () => {} })).toThrow(
      /already registered/,
    );
  });

  it("does not run disabled or unknown commands", async () => {
    const { registry } = setup();
    const run = vi.fn();
    registry.register({ id: "off", title: "Off", category: "Edit", when: () => false, run });
    expect(registry.isEnabled("off")).toBe(false);
    await expect(registry.execute("off")).resolves.toBe(false);
    await expect(registry.execute("missing")).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("unregisters via the returned disposer", () => {
    const { registry } = setup();
    const dispose = registry.register({ id: "tmp", title: "Tmp", category: "Help", run: () => {} });
    dispose();
    expect(registry.get("tmp")).toBeUndefined();
  });

  it("filters by category", () => {
    const { registry } = setup();
    registerCoreCommands(registry);
    const view = registry.list("View");
    expect(view.length).toBeGreaterThan(0);
    expect(view.every((c) => c.category === "View")).toBe(true);
  });

  it("core view commands change layout state", async () => {
    const { store, registry } = setup();
    registerCoreCommands(registry);
    const before = store.getState().layout;
    await registry.execute("view.toggleExplorer");
    await registry.execute("view.togglePreview");
    await registry.execute("view.toggleDock");
    await registry.execute("view.openSettings");
    const after = store.getState();
    expect(after.layout.explorerOpen).toBe(!before.explorerOpen);
    expect(after.layout.previewOpen).toBe(!before.previewOpen);
    expect(after.layout.dockOpen).toBe(!before.dockOpen);
    expect(after.ui.settingsOpen).toBe(true);
  });
});
