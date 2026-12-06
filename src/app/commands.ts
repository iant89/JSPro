import type { WorkspaceServices } from "../services/files/workspaceServices";
import { registerConsoleCommands } from "./consoleCommands";
import { registerEditCommands } from "./editCommands";
import { registerFileCommands } from "./fileCommands";
import { registerPreviewCommands } from "./previewCommands";
import { registerProblemCommands } from "./problemCommands";
import { registerStatementCommands } from "./statementCommands";
import { registerRunCommands } from "./runCommands";
import type { PreviewService } from "../services/preview/PreviewService";
import type { ExecutionService } from "../services/execution/ExecutionService";
import { registerFormatCommands } from "./formatCommands";
import { registerTabCommands } from "./tabCommands";
import { registerTransferCommands } from "./transferCommands";
import type { AppStore } from "./appStore";
import type { BottomDockTab } from "../types/settings";
import { getEditorSession } from "../components/Editor/editorSessionRegistry";
import { isQuickSymbolToolbarVisible } from "../components/QuickSymbolToolbar/visibility";
import { layoutActions, settingsActions, uiActions } from "./appStore";

export type CommandCategory = "File" | "Edit" | "View" | "Debug" | "Help";

/** Optional arguments for commands that act on a specific target (e.g. a file id). */
export type CommandArgs = Readonly<Record<string, unknown>>;

export interface CommandContext {
  store: AppStore;
  /** Projects and files. Absent in tests that only exercise store-level commands. */
  workspace?: WorkspaceServices;
  /** Run lifecycle. Absent in tests that do not wire it; Run and Stop are then disabled. */
  execution?: ExecutionService;
  /** Live preview. Absent in tests that do not wire it; its commands are then disabled. */
  preview?: PreviewService;
}

export interface Command {
  id: string;
  title: string;
  category: CommandCategory;
  /** e.g. "Mod+S", "Mod+Shift+P", "F5". "Mod" is Cmd on Apple platforms, Ctrl elsewhere. */
  shortcut?: string;
  /** When false the command renders disabled; it is never shown as working while broken. */
  when?: (ctx: CommandContext, args?: CommandArgs) => boolean;
  /**
   * Opt-in: the shortcut's default browser action (e.g. F5 reload) is cancelled even while the
   * command is disabled. Not for editing shortcuts (Undo, Select All), which must keep working in text fields.
   */
  claimShortcut?: boolean;
  /** True for commands that need arguments (invoked by UI controls, not listed in menus). */
  hidden?: boolean;
  run: (ctx: CommandContext, args?: CommandArgs) => void | Promise<void>;
}

export class CommandRegistry {
  private readonly commands = new Map<string, Command>();

  constructor(private readonly ctx: CommandContext) {}

  register(command: Command): () => void {
    if (this.commands.has(command.id)) {
      throw new Error(`Command already registered: ${command.id}`);
    }
    this.commands.set(command.id, command);
    return () => {
      this.commands.delete(command.id);
    };
  }

  get(id: string): Command | undefined {
    return this.commands.get(id);
  }

  list(category?: CommandCategory): Command[] {
    const all = [...this.commands.values()];
    return category === undefined ? all : all.filter((c) => c.category === category);
  }

  isEnabled(id: string, args?: CommandArgs): boolean {
    const command = this.commands.get(id);
    if (command === undefined) return false;
    return command.when?.(this.ctx, args) ?? true;
  }

  /** Runs a command. Returns false if it is unknown or disabled. */
  async execute(id: string, args?: CommandArgs): Promise<boolean> {
    const command = this.commands.get(id);
    if (command === undefined || !this.isEnabled(id, args)) return false;
    await (args === undefined ? command.run(this.ctx) : command.run(this.ctx, args));
    return true;
  }
}

/**
 * Commands implemented so far. Every PROMPT.md section 5 menu item is added
 * here as its feature lands (see ROADMAP P7-01), never as a placeholder.
 */
export function registerCoreCommands(registry: CommandRegistry): void {
  registry.register({
    id: "view.toggleExplorer",
    title: "Toggle Explorer",
    category: "View",
    shortcut: "Mod+B",
    run: ({ store }) => layoutActions.toggleExplorer(store),
  });
  registry.register({
    id: "view.togglePreview",
    title: "Toggle Preview Panel",
    category: "View",
    shortcut: "Mod+Shift+V",
    run: ({ store }) => layoutActions.togglePreview(store),
  });
  registry.register({
    id: "view.toggleDock",
    title: "Toggle Bottom Dock",
    category: "View",
    shortcut: "Mod+J",
    run: ({ store }) => layoutActions.toggleDock(store),
  });
  registry.register({
    id: "view.toggleQuickSymbolToolbar",
    title: "Toggle Quick-Symbol Toolbar",
    category: "View",
    run: ({ store }) => {
      const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
      const focused = getEditorSession()?.view.hasFocus ?? false;
      const visible = isQuickSymbolToolbarVisible(store.getState().settings.quickSymbolToolbar, touch, focused);
      settingsActions.patch(store, { quickSymbolToolbar: visible ? "never" : "always" });
    },
  });
  registry.register({
    id: "view.openSettings",
    title: "Application Settings",
    category: "View",
    shortcut: "Mod+,",
    run: ({ store }) => uiActions.setSettingsOpen(store, true),
  });
  const dockTabs: ReadonlyArray<[BottomDockTab, string]> = [
    ["console", "Console"],
    ["problems", "Problems"],
    ["statements", "Statements"],
    ["debugger", "Debugger"],
    ["timeline", "Timeline"],
  ];
  for (const [tab, title] of dockTabs) {
    registry.register({
      id: dockTabCommandId(tab),
      title: `Show ${title}`,
      category: "View",
      run: ({ store }) => layoutActions.showDockTab(store, tab),
    });
  }
  registerConsoleCommands(registry);
  registerEditCommands(registry);
  registerFormatCommands(registry);
  registerFileCommands(registry);
  registerPreviewCommands(registry);
  registerProblemCommands(registry);
  registerRunCommands(registry);
  registerStatementCommands(registry);
  registerTabCommands(registry);
  registerTransferCommands(registry);
  registry.register({
    id: "help.about",
    title: "About JSPro",
    category: "Help",
    run: ({ store }) => uiActions.setAboutOpen(store, true),
  });
}

/** Command id that reveals a bottom dock tab (e.g. "view.showConsole"). */
export function dockTabCommandId(tab: BottomDockTab): string {
  return `view.show${tab.charAt(0).toUpperCase()}${tab.slice(1)}`;
}
