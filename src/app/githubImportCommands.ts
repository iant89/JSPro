import { projectDialogActions } from "./appStore";
import type { CommandRegistry } from "./commands";

const isOnline = () => typeof navigator === "undefined" || navigator.onLine;

/**
 * GitHub import command. Disabled while offline (the dialog says why if it is already open) and in
 * tests without a workspace. The dialog itself is a lazy chunk mounted by ProjectDialogsMount.
 */
export function registerGitHubImportCommands(registry: CommandRegistry): void {
  registry.register({
    id: "project.importGitHub",
    title: "Import from GitHub…",
    category: "File",
    when: (ctx) => ctx.workspace !== undefined && isOnline(),
    run: (ctx) => projectDialogActions.openDialog(ctx.store, "github-import"),
  });
}
