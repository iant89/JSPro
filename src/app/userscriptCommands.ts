import { userscriptActions } from "./appStore";
import type { CommandContext, CommandRegistry } from "./commands";
import { isUserscriptEditable } from "../components/UserscriptEditor/model";

/** The active file when it can hold a userscript block (`.js`, `.mjs`, `.user.js`, `.ts`, `.tsx`, `.jsx`). */
function editableActiveFile(ctx: CommandContext) {
  const id = ctx.store.getState().workspace.activeFileId;
  if (id === null) return null;
  const node = ctx.store.getState().projects.nodes.find((n) => n.id === id);
  return node !== undefined && node.kind === "file" && isUserscriptEditable(node.name) ? node : null;
}

/** Userscript Editor command. Registered once from `registerCoreCommands`. */
export function registerUserscriptCommands(registry: CommandRegistry): void {
  registry.register({
    id: "userscript.openEditor",
    title: "Userscript Editor",
    category: "File",
    when: (ctx) => editableActiveFile(ctx) !== null,
    run: (ctx) => {
      const file = editableActiveFile(ctx);
      if (file !== null) userscriptActions.open(ctx.store, file.id);
    },
  });
}
