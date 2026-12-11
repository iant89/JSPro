import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MobileMenuDrawer } from "../../src/components/TopBar/MobileMenuDrawer";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import { createServices, renderWithServices } from "./testUtils";
import { createInitialState } from "../../src/app/appStore";

/** One row per PROMPT.md section 5 menu item, mapped to the command that implements it. */
const SECTION_5: ReadonlyArray<[item: string, commandId: string]> = [
  ["New Project", "project.new"],
  ["Open Project", "project.open"],
  ["New File", "file.newFile"],
  ["New Folder", "file.newFolder"],
  ["Open File", "file.openFile"],
  ["Import Files", "file.importFiles"],
  ["Save", "file.save"],
  ["Export File", "file.exportFile"],
  ["Export ZIP", "file.exportProjectZip"],
  ["Userscript Editor", "userscript.openEditor"],
  ["Export Userscript", "userscript.exportJs"],
  ["Undo", "edit.undo"],
  ["Redo", "edit.redo"],
  ["Find", "edit.find"],
  ["Replace", "edit.replace"],
  ["Select All", "edit.selectAll"],
  ["Format", "edit.formatDocument"],
  ["Toggle Explorer", "view.toggleExplorer"],
  ["Toggle Preview", "view.togglePreview"],
  ["Toggle Dock", "view.toggleDock"],
  ["Toggle Quick-Symbol Toolbar", "view.toggleQuickSymbolToolbar"],
  ["Settings", "view.openSettings"],
  ["Run", "run.run"],
  ["Stop", "run.stop"],
  ["Analyze", "run.analyze"],
  ["Record & Trace", "debug.recordTrace"],
  ["Toggle Breakpoint", "run.toggleBreakpoint"],
  ["Step Forward", "debug.forward"],
  ["Step Back", "debug.back"],
  ["Step Over", "debug.over"],
  ["Step Into", "debug.into"],
  ["Step Out", "debug.out"],
  ["Keyboard Shortcuts", "help.keyboardShortcuts"],
  ["About", "help.about"],
];

describe("PROMPT section 5 command coverage", () => {
  const { commands } = createServices();
  const menuIds = new Set(buildMenuModel(commands).flatMap((m) => flattenMenuItems(m.entries).map((i) => i.id)));

  it.each(SECTION_5)("%s → %s is registered, visible and in the desktop menu", (_item, id) => {
    const command = commands.get(id);
    expect(command, `${id} is not registered`).toBeDefined();
    expect(command?.hidden).not.toBe(true);
    expect(menuIds.has(id)).toBe(true);
  });

  it("shows every section 5 command in the mobile drawer", async () => {
    renderWithServices(<MobileMenuDrawer />, { ui: { ...createInitialState().ui, mobileMenuOpen: true, mobileLayout: true } });
    // The drawer renders the same menu model: top-level commands as buttons, nested ones behind their submenu
    // button (disabled while none of its commands is enabled, so it cannot always be expanded here).
    const buttonNames = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    const has = (title: string) => buttonNames.some((n) => n.includes(title));
    const missing: string[] = [];
    for (const [item, id] of SECTION_5) {
      let found = false;
      const visit = (entries: ReturnType<typeof buildMenuModel>[number]["entries"], via: string | null) => {
        for (const e of entries) {
          if (e.kind === "item" && e.id === id) found = has(via ?? e.title);
          else if (e.kind === "submenu") visit(e.entries, via ?? e.title);
        }
      };
      for (const m of buildMenuModel(commands)) visit(m.entries, null);
      if (!found) missing.push(item);
    }
    expect(missing).toEqual([]);
  });

  it("gives no two commands the same shortcut", () => {
    const seen = new Map<string, string>();
    for (const c of commands.list()) {
      if (c.shortcut === undefined) continue;
      const key = c.shortcut.toLowerCase();
      expect(seen.get(key), `${c.id} and ${seen.get(key)} share ${c.shortcut}`).toBeUndefined();
      seen.set(key, c.id);
    }
  });

  it("assigns the Phase 7 shortcuts", () => {
    const expected: Record<string, string> = {
      "file.openFile": "Mod+P",
      "help.keyboardShortcuts": "F1",
      "debug.over": "F10",
      "debug.into": "F11",
      "debug.out": "Shift+F11",
      "debug.back": "Shift+F10",
      "run.analyze": "Mod+Alt+Shift+A",
      "debug.recordTrace": "Alt+F5",
    };
    for (const [id, shortcut] of Object.entries(expected)) expect(commands.get(id)?.shortcut).toBe(shortcut);
  });
});
