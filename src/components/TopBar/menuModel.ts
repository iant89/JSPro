import type { CommandCategory, CommandRegistry } from "../../app/commands";

export interface MenuItemModel {
  kind: "item";
  id: string;
  title: string;
  shortcut?: string;
  enabled: boolean;
}

export interface MenuSubmenuModel {
  kind: "submenu";
  /** Stable key, unique within its parent (e.g. "export"). */
  id: string;
  title: string;
  /** Enabled while at least one descendant command is enabled. */
  enabled: boolean;
  entries: MenuEntryModel[];
}

export interface MenuSeparatorModel {
  kind: "separator";
  id: string;
}

export type MenuEntryModel = MenuItemModel | MenuSubmenuModel | MenuSeparatorModel;

export interface MenuModel {
  category: CommandCategory;
  /** Text shown on the menu bar and as the drawer group heading. */
  label: string;
  entries: MenuEntryModel[];
}

/** Layout spec: a command id, a separator, or a titled submenu. Order is display order. */
type LayoutEntry = string | "-" | { submenu: string; title: string; items: LayoutEntry[] };

const CATEGORY_ORDER: readonly CommandCategory[] = ["File", "Edit", "View", "Debug", "Help"];

/** PROMPT.md section 5 calls the Debug category "Debug / Run"; it holds Run, Stop and the debugger, so it reads "Run / Debug". */
const CATEGORY_LABEL: Readonly<Record<CommandCategory, string>> = {
  File: "File",
  Edit: "Edit",
  View: "View",
  Debug: "Run / Debug",
  Help: "Help",
};

/**
 * How each menu is grouped. Commands still come only from the registry: ids that are not registered
 * (or are hidden) are skipped, and any visible command this layout does not name is appended to its
 * category after a separator, so a newly registered command can never disappear from the menus.
 */
const LAYOUT: Readonly<Record<CommandCategory, readonly LayoutEntry[]>> = {
  File: [
    "project.new",
    "project.open",
    "-",
    "file.openFile",
    "file.newFile",
    "file.newFolder",
    "-",
    "file.save",
    "editor.closeActiveTab",
    "-",
    "file.rename",
    "file.delete",
    "-",
    "file.importFiles",
    "project.importGitHub",
    "git.commitPush",
    { submenu: "export", title: "Export", items: ["file.exportFile", "file.exportProjectZip"] },
    {
      submenu: "userscript",
      title: "Userscript",
      items: [
        "userscript.openEditor",
        "-",
        "userscript.exportJs",
        "userscript.exportUserJs",
        "userscript.exportWithoutMetadata",
        "userscript.openInNewTab",
        "userscript.copySource",
      ],
    },
  ],
  Edit: [
    "edit.undo",
    "edit.redo",
    "-",
    "edit.find",
    "edit.replace",
    "edit.closeFind",
    "edit.selectAll",
    "-",
    { submenu: "folding", title: "Folding", items: ["edit.foldAtCursor", "edit.unfoldAtCursor", "edit.foldAll", "edit.unfoldAll"] },
    "edit.formatDocument",
  ],
  View: [
    "view.toggleExplorer",
    "view.togglePreview",
    "view.toggleDock",
    "view.toggleQuickSymbolToolbar",
    "view.toggleQuickToolbarMode",
    "-",
    {
      submenu: "panel",
      title: "Bottom Panel",
      items: [
        "view.showConsole",
        "view.showProblems",
        "view.showStatements",
        "view.showDebugger",
        "view.showTimeline",
      ],
    },
    { submenu: "preview", title: "Preview", items: ["preview.refresh", "preview.toggleAutoRefresh"] },
    { submenu: "console", title: "Console", items: ["console.clear", "console.togglePreserve"] },
    { submenu: "tabs", title: "Editor Tabs", items: ["editor.nextTab", "editor.previousTab"] },
    "-",
    "view.openSettings",
    { submenu: "vault", title: "Credential Vault", items: ["vault.manage", "vault.unlock", "vault.lock"] },
  ],
  Debug: [
    "run.run",
    "run.stop",
    "run.analyze",
    "debug.recordTrace",
    "-",
    {
      submenu: "steps",
      title: "Step Through Trace",
      items: [
        "debug.first",
        "debug.back",
        "debug.forward",
        "debug.into",
        "debug.over",
        "debug.out",
        "debug.last",
        "-",
        "debug.previousBreakpoint",
        "debug.nextBreakpoint",
      ],
    },
    "run.toggleBreakpoint",
  ],
  Help: ["help.keyboardShortcuts", "help.loadTestSuite", "-", "help.about"],
};

function toEntry(registry: CommandRegistry, id: string): MenuItemModel | null {
  const c = registry.get(id);
  if (c === undefined || c.hidden === true) return null;
  return {
    kind: "item",
    id: c.id,
    title: registry.titleOf(c.id) ?? c.title,
    ...(c.shortcut !== undefined ? { shortcut: c.shortcut } : {}),
    enabled: registry.isEnabled(c.id),
  };
}

function build(registry: CommandRegistry, layout: readonly LayoutEntry[], used: Set<string>, path: string): MenuEntryModel[] {
  const out: MenuEntryModel[] = [];
  for (const spec of layout) {
    if (spec === "-") {
      out.push({ kind: "separator", id: `${path}/sep${out.length}` });
    } else if (typeof spec === "string") {
      const item = toEntry(registry, spec);
      if (item !== null) {
        used.add(spec);
        out.push(item);
      }
    } else {
      const entries = build(registry, spec.items, used, `${path}/${spec.submenu}`);
      if (entries.length > 0) {
        out.push({
          kind: "submenu",
          id: spec.submenu,
          title: spec.title,
          enabled: entries.some((e) => (e.kind === "item" || e.kind === "submenu") && e.enabled),
          entries,
        });
      }
    }
  }
  return tidy(out);
}

/** Drops leading, trailing and doubled separators left behind by skipped commands. */
function tidy(entries: MenuEntryModel[]): MenuEntryModel[] {
  const out: MenuEntryModel[] = [];
  for (const e of entries) {
    if (e.kind === "separator" && (out.length === 0 || out[out.length - 1]?.kind === "separator")) continue;
    out.push(e);
  }
  while (out[out.length - 1]?.kind === "separator") out.pop();
  return out;
}

/** Menus come only from the registry; categories without visible commands are omitted. */
export function buildMenuModel(registry: CommandRegistry): MenuModel[] {
  const used = new Set<string>();
  const menus: MenuModel[] = [];
  for (const category of CATEGORY_ORDER) {
    const entries = build(registry, LAYOUT[category], used, category);
    const extras = registry
      .list(category)
      .filter((c) => c.hidden !== true && !used.has(c.id))
      .map((c) => toEntry(registry, c.id))
      .filter((e): e is MenuItemModel => e !== null);
    if (extras.length > 0) {
      if (entries.length > 0) entries.push({ kind: "separator", id: `${category}/sep-extra` });
      entries.push(...extras);
    }
    if (entries.length > 0) menus.push({ category, label: CATEGORY_LABEL[category], entries });
  }
  return menus;
}

/** Every command item under `entries`, depth-first in display order (submenus flattened). */
export function flattenMenuItems(entries: readonly MenuEntryModel[]): MenuItemModel[] {
  return entries.flatMap((e) => (e.kind === "item" ? [e] : e.kind === "submenu" ? flattenMenuItems(e.entries) : []));
}
