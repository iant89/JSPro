import type { CommandCategory, CommandRegistry } from "./commands";

export interface ShortcutRow {
  id: string;
  title: string;
  shortcut: string;
}

export interface ShortcutGroup {
  category: CommandCategory;
  rows: ShortcutRow[];
}

const ORDER: readonly CommandCategory[] = ["File", "Edit", "View", "Debug", "Help"];

/** Every command that has a shortcut, grouped by category. Generated from the registry, never hand-listed. */
export function listShortcuts(registry: CommandRegistry): ShortcutGroup[] {
  const groups: ShortcutGroup[] = [];
  for (const category of ORDER) {
    const rows = registry
      .list(category)
      .filter((c) => c.shortcut !== undefined)
      .map((c) => ({ id: c.id, title: registry.titleOf(c.id) ?? c.title, shortcut: c.shortcut as string }));
    if (rows.length > 0) groups.push({ category, rows });
  }
  return groups;
}
