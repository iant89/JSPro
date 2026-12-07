import { describe, expect, it } from "vitest";
import { iconForCommand, SEVERITY_ICONS } from "../../src/components/icons/commandIcons";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import { createServices } from "./testUtils";

describe("commandIcons", () => {
  it("gives every menu command and every submenu an icon", () => {
    const { commands } = createServices();
    const missing: string[] = [];
    const visit = (entries: ReturnType<typeof buildMenuModel>[number]["entries"]) => {
      for (const e of entries) {
        if (e.kind === "submenu") {
          if (iconForCommand(`submenu:${e.id}`) === undefined) missing.push(`submenu:${e.id}`);
          visit(e.entries);
        }
      }
    };
    for (const m of buildMenuModel(commands)) {
      visit(m.entries);
      for (const item of flattenMenuItems(m.entries)) if (iconForCommand(item.id) === undefined) missing.push(item.id);
    }
    expect(missing).toEqual([]);
  });

  it("gives the Statements, Debugger and severity controls the same icons as the shared map", () => {
    const ids = [
      "statements.first",
      "statements.previous",
      "statements.next",
      "statements.last",
      "debug.recordTrace",
      "debug.first",
      "debug.back",
      "debug.forward",
      "debug.into",
      "debug.over",
      "debug.out",
      "debug.last",
      "debug.previousBreakpoint",
      "debug.nextBreakpoint",
    ];
    expect(ids.filter((id) => iconForCommand(id) === undefined)).toEqual([]);
    expect(SEVERITY_ICONS.error).toBeDefined();
    expect(SEVERITY_ICONS.warning).toBeDefined();
    expect(SEVERITY_ICONS.information).toBeDefined();
  });
});
