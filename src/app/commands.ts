import type { WorkspaceServices } from "../services/files/workspaceServices";
import { registerBreakpointCommands } from "./breakpointCommands";
import { registerDebuggerCommands } from "./debuggerCommands";
import { registerConsoleCommands } from "./consoleCommands";
import { registerEditCommands } from "./editCommands";
import { registerFileCommands } from "./fileCommands";
import { registerGitHubImportCommands } from "./githubImportCommands";
import { registerProjectCommands } from "./projectCommands";
import { registerPreviewCommands } from "./previewCommands";
import { registerAnalyzeCommand, registerHiddenWarningCommands, registerProblemCommands } from "./problemCommands";
import { registerStatementCommands } from "./statementCommands";
import { registerRunCommands } from "./runCommands";
import type { PreviewService } from "../services/preview/PreviewService";
import type { ExecutionService } from "../services/execution/ExecutionService";
import { registerFormatCommands } from "./formatCommands";
import { registerTimelineCommands } from "./timelineCommands";
import { registerTabCommands } from "./tabCommands";
import { registerTransferCommands } from "./transferCommands";
import { registerUserscriptCommands } from "./userscriptCommands";
import { registerUserscriptExportCommands } from "./userscriptExportCommands";
import { registerVaultCommands } from "./vaultCommands";
import { registerGitCommands } from "./gitCommands";
import type { AppStore } from "./appStore";
import type { DiagnosticTimelineService } from "../services/timeline/DiagnosticTimelineService";
import type { DiagnosticService } from "../services/diagnostics/DiagnosticService";
import type { VaultClient } from "../services/vault/VaultClient";
import type { BottomDockTab } from "../types/settings";
import { getEditorSession } from "../components/Editor/editorSessionRegistry";
import { isQuickSymbolToolbarVisible } from "../components/QuickSymbolToolbar/visibility";
import { dialogActions, layoutActions, SETTINGS_SECTION_IDS, settingsActions, uiActions } from "./appStore";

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
  /** On-demand diagnostics. Absent in tests that do not wire it; Analyze Code is then disabled. */
  diagnostics?: DiagnosticService;
  /** Diagnostic history. Absent in tests that do not wire it; Clear Timeline is then disabled. */
  timeline?: DiagnosticTimelineService;
  /** Credential vault. Absent in tests that do not wire it; vault commands are then disabled. */
  vault?: VaultClient;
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
  /** Opt-in: the shortcut does nothing while a modal dialog is open (e.g. debugger steps behind a prompt). */
  blockedInDialogs?: boolean;
  /** True for commands that need arguments (invoked by UI controls, not listed in menus). */
  hidden?: boolean;
  /** Optional label that depends on current state (e.g. the next mode). Falls back to `title`. */
  displayTitle?: (ctx: CommandContext) => string;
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

  /** The label to show for a command right now (its `displayTitle` when it has one). */
  titleOf(id: string): string | undefined {
    const command = this.commands.get(id);
    if (command === undefined) return undefined;
    return command.displayTitle?.(this.ctx) ?? command.title;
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
    id: "view.toggleQuickToolbarMode",
    title: "Toggle Quick Toolbar Mode",
    category: "View",
    displayTitle: ({ store }) =>
      store.getState().settings.quickToolbarMode === "navigation"
        ? "Switch Quick Toolbar to Symbols"
        : "Switch Quick Toolbar to Navigation Keys",
    run: ({ store }) => {
      const next = store.getState().settings.quickToolbarMode === "navigation" ? "symbols" : "navigation";
      settingsActions.patch(store, { quickToolbarMode: next });
    },
  });
  registry.register({
    id: "view.openSettings",
    title: "Application Settings",
    category: "View",
    shortcut: "Mod+,",
    // Optional `{ section }` deep-links to a Settings section; an unknown id opens the default view.
    run: ({ store }, args) => {
      const section = SETTINGS_SECTION_IDS.find((id) => id === args?.["section"]);
      uiActions.openSettings(store, section ?? null);
    },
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
  registerProjectCommands(registry);
  registerGitHubImportCommands(registry);
  registerVaultCommands(registry);
  registerGitCommands(registry);
  registerPreviewCommands(registry);
  registerProblemCommands(registry);
  registerHiddenWarningCommands(registry);
  registerTimelineCommands(registry);
  registerAnalyzeCommand(registry);
  registerRunCommands(registry);
  registerBreakpointCommands(registry);
  registerDebuggerCommands(registry);
  registerStatementCommands(registry);
  registerTabCommands(registry);
  registerTransferCommands(registry);
  registerUserscriptCommands(registry);
  registerUserscriptExportCommands(registry);
  registry.register({
    id: "help.keyboardShortcuts",
    title: "Keyboard Shortcuts",
    category: "Help",
    shortcut: "F1",
    claimShortcut: true,
    run: ({ store }) => dialogActions.setShortcutsOpen(store, true),
  });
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
