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
  it("registers no project commands yet, so the File menu shows none of them", () => {
    const store = createAppStore();
    const registry = new CommandRegistry({ store });
    registerCoreCommands(registry);
    for (const id of ["project.new", "project.open", "project.importGitHub"]) {
      expect(registry.get(id)).toBeUndefined();
    }
    const fileItems = flattenMenuItems(buildMenuModel(registry).find((m) => m.category === "File")?.entries ?? []);
    expect(fileItems.some((item) => item.id.startsWith("project."))).toBe(false);
    expect(fileItems.some((item) => item.id === "file.newFile")).toBe(true);
  });
});
