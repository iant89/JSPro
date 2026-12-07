import { describe, expect, it } from "vitest";
import { iconForCommand } from "../../src/components/icons/commandIcons";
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
});
