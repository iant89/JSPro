import type { CommandCategory, CommandRegistry } from "../../app/commands";

export interface MenuItemModel {
  id: string;
  title: string;
  shortcut?: string;
  enabled: boolean;
}

export interface MenuModel {
  category: CommandCategory;
  items: MenuItemModel[];
}

const CATEGORY_ORDER: readonly CommandCategory[] = ["File", "Edit", "View", "Debug", "Help"];

/** Menus come only from the registry; categories without commands are omitted. */
export function buildMenuModel(registry: CommandRegistry): MenuModel[] {
  const menus: MenuModel[] = [];
  for (const category of CATEGORY_ORDER) {
    const items = registry.list(category).filter((c) => c.hidden !== true).map((c) => ({
      id: c.id,
      title: c.title,
      ...(c.shortcut !== undefined ? { shortcut: c.shortcut } : {}),
      enabled: registry.isEnabled(c.id),
    }));
    if (items.length > 0) menus.push({ category, items });
  }
  return menus;
}
