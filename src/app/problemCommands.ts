import type { CommandArgs, CommandRegistry } from "./commands";
import { diagnosticsActions, layoutActions } from "./appStore";
import { prepareReveal } from "./revealLocation";

function diagnosticIdArg(args: CommandArgs | undefined): string | null {
  const id = args?.["diagnosticId"];
  return typeof id === "string" && id !== "" ? id : null;
}

/**
 * Run menu "Analyze Code": runs one diagnostics analysis now (no debounce) and shows the Problems tab.
 * Disabled while diagnostics are not wired or an analysis is already running.
 */
export function registerAnalyzeCommand(registry: CommandRegistry): void {
  registry.register({
    id: "run.analyze",
    title: "Analyze Code",
    category: "Debug",
    shortcut: "Mod+Alt+Shift+A",
    when: ({ diagnostics, store }) => diagnostics !== undefined && store.getState().diagnostics.status !== "analyzing",
    run: async ({ store, diagnostics }) => {
      if (diagnostics === undefined) return;
      layoutActions.showDockTab(store, "problems");
      await diagnostics.runNow();
    },
  });
}

/**
 * Problems tab commands. `problems.goTo` opens the problem's file (through TabService) and asks the
 * editor to select and reveal the range. It takes a `diagnosticId`, so it is hidden from menus.
 */
export function registerProblemCommands(registry: CommandRegistry): void {
  registry.register({
    id: "problems.goTo",
    title: "Go to Problem",
    category: "View",
    hidden: true,
    when: (ctx, args) => {
      const id = diagnosticIdArg(args);
      return ctx.workspace !== undefined && id !== null && ctx.store.getState().diagnostics.items.some((d) => d.id === id);
    },
    run: (ctx, args) => {
      const id = diagnosticIdArg(args);
      if (id === null) return;
      const diagnostic = ctx.store.getState().diagnostics.items.find((d) => d.id === id);
      if (diagnostic === undefined) return;
      if (!prepareReveal(ctx, diagnostic.fileId)) return;
      diagnosticsActions.requestFocus(ctx.store, id);
    },
  });
}
