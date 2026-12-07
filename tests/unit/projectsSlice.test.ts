import { describe, expect, it } from "vitest";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { createAppStore, createInitialState, projectDialogActions } from "../../src/app/appStore";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";

describe("projectDialogs slice", () => {
  it("starts with no dialog open and the New File chooser closed", () => {
    const state = createInitialState();
    expect(state.projectDialogs).toEqual({ dialog: null, newFileOpen: false, newFileParentId: null });
  });

  it("opens one dialog at a time and closes it", () => {
    const store = createAppStore();
    projectDialogActions.openDialog(store, "new-project");
    expect(store.getState().projectDialogs.dialog).toBe("new-project");
    projectDialogActions.openDialog(store, "github-import");
    expect(store.getState().projectDialogs.dialog).toBe("github-import");
    projectDialogActions.closeDialog(store);
    expect(store.getState().projectDialogs.dialog).toBeNull();
  });

  it("does not change state when closing with nothing open", () => {
    const store = createAppStore();
    const before = store.getState();
    projectDialogActions.closeDialog(store);
    expect(store.getState()).toBe(before);
  });
});

describe("project command scaffold", () => {
  it("registers project.new and project.open (P6B-03) but not project.importGitHub (P6B-06)", () => {
    const store = createAppStore();
    const registry = new CommandRegistry({ store });
    registerCoreCommands(registry);
    expect(registry.get("project.new")).toBeDefined();
    expect(registry.get("project.open")).toBeDefined();
    expect(registry.get("project.importGitHub")).toBeUndefined();
    const fileItems = flattenMenuItems(buildMenuModel(registry).find((m) => m.category === "File")?.entries ?? []);
    const ids = fileItems.map((item) => item.id);
    expect(ids).toContain("project.new");
    expect(ids).toContain("project.open");
    expect(ids).not.toContain("project.importGitHub");
    // Rename and Delete need a project id, so they are not menu items.
    expect(ids).not.toContain("project.rename");
    expect(ids).not.toContain("project.delete");
    expect(ids).toContain("file.newFile");
  });
});
