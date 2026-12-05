import type { CommandArgs, CommandRegistry } from "./commands";
import { diagnosticsActions } from "./appStore";

function diagnosticIdArg(args: CommandArgs | undefined): string | null {
  const id = args?.["diagnosticId"];
  return typeof id === "string" && id !== "" ? id : null;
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
      if (ctx.workspace?.tabs.open(diagnostic.fileId) !== true) return;
      diagnosticsActions.requestFocus(ctx.store, id);
    },
  });
}
