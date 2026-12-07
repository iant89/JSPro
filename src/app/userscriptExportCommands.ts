import { notificationActions } from "./appStore";
import type { CommandContext, CommandRegistry } from "./commands";
import { downloadBlob } from "../services/export/download";
import { openSourceInNewTab } from "../services/export/openInNewTab";
import {
  buildUserscriptExport,
  hasMetadataBlock,
  isUserscriptSourceName,
  type UserscriptExportKind,
} from "../services/export/UserscriptExporter";

function activeScript(ctx: CommandContext): { name: string; content: string } | undefined {
  const id = ctx.store.getState().workspace.activeFileId;
  const file = id === null ? undefined : ctx.workspace?.files.get(id);
  return file !== undefined && isUserscriptSourceName(file.name) ? { name: file.name, content: file.content } : undefined;
}

function activeScriptWithBlock(ctx: CommandContext): boolean {
  const file = activeScript(ctx);
  return file !== undefined && hasMetadataBlock(file.content);
}

/** Userscript export commands. Registered once from `registerCoreCommands`. */
export function registerUserscriptExportCommands(registry: CommandRegistry): void {
  const exportCommand = (id: string, title: string, kind: UserscriptExportKind, needsBlock: boolean) =>
    registry.register({
      id,
      title,
      category: "File",
      when: needsBlock ? activeScriptWithBlock : (ctx) => activeScript(ctx) !== undefined,
      run: (ctx) => {
        const file = activeScript(ctx);
        const out = file === undefined ? null : buildUserscriptExport(kind, file.name, file.content);
        if (out === null) return;
        downloadBlob(out.filename, out.blob);
      },
    });
  exportCommand("userscript.exportJs", "Export as .js", "js", false);
  exportCommand("userscript.exportUserJs", "Export as .user.js", "userJs", true);
  exportCommand("userscript.exportWithoutMetadata", "Export without Metadata", "withoutMetadata", true);

  registry.register({
    id: "userscript.openInNewTab",
    title: "Open in New Tab",
    category: "File",
    when: activeScriptWithBlock,
    // Synchronous on purpose: window.open must happen inside the click, not after an await.
    run: (ctx) => {
      const file = activeScript(ctx);
      if (file === undefined) return;
      if (!openSourceInNewTab(file.content)) {
        notificationActions.push(
          ctx.store,
          "warning",
          "The browser blocked the new tab. Allow pop-ups for this site, or download the file instead.",
          { label: "Download .user.js", commandId: "userscript.exportUserJs" },
        );
      }
    },
  });

  registry.register({
    id: "userscript.copySource",
    title: "Copy Source",
    category: "File",
    when: (ctx) => activeScript(ctx) !== undefined,
    run: async (ctx) => {
      const file = activeScript(ctx);
      if (file === undefined) return;
      try {
        await navigator.clipboard.writeText(file.content);
        notificationActions.push(ctx.store, "info", "Copied the source to the clipboard.");
      } catch {
        notificationActions.push(ctx.store, "error", "Could not copy to the clipboard. Check the browser's clipboard permission.");
      }
    },
  });
}
