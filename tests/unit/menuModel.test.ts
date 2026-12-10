import { describe, expect, it } from "vitest";
import { buildMenuModel, flattenMenuItems, type MenuEntryModel } from "../../src/components/TopBar/menuModel";
import { createServices } from "./testUtils";

describe("menuModel", () => {
  it("lists every visible registry command exactly once", () => {
    const { commands } = createServices();
    const ids = buildMenuModel(commands).flatMap((m) => flattenMenuItems(m.entries).map((i) => i.id));
    const visible = commands.list().filter((c) => c.hidden !== true).map((c) => c.id);
    expect([...ids].sort()).toEqual([...visible].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("groups related commands into submenus", () => {
    const { commands } = createServices();
    const menus = buildMenuModel(commands);
    const submenus = (cat: string) =>
      menus.find((m) => m.category === cat)!.entries.filter((e) => e.kind === "submenu").map((e) => e.kind === "submenu" ? e.title : "");
    expect(submenus("File")).toEqual(["Export", "Userscript"]);
    expect(submenus("Edit")).toEqual(["Folding"]);
    expect(submenus("View")).toEqual(["Bottom Panel", "Preview", "Console", "Editor Tabs", "Credential Vault"]);
  });

  it("never starts or ends a menu or a submenu with a separator, or doubles one", () => {
    const { commands } = createServices();
    const check = (entries: MenuEntryModel[]) => {
      expect(entries[0]?.kind).not.toBe("separator");
      expect(entries[entries.length - 1]?.kind).not.toBe("separator");
      entries.forEach((e, i) => {
        if (e.kind === "separator") expect(entries[i + 1]?.kind).not.toBe("separator");
        if (e.kind === "submenu") check(e.entries);
      });
    };
    for (const m of buildMenuModel(commands)) check(m.entries);
  });

  it("appends commands the layout does not name, and drops submenus with no registered commands", () => {
    const { commands } = createServices();
    commands.register({ id: "edit.brandNew", title: "Brand New", category: "Edit", run: () => {} });
    const edit = buildMenuModel(commands).find((m) => m.category === "Edit")!;
    expect(flattenMenuItems(edit.entries).at(-1)?.title).toBe("Brand New");
    const empty = buildMenuModel({ get: () => undefined, list: () => [], isEnabled: () => false } as never);
    expect(empty).toEqual([]);
  });
});
