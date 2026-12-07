import { notificationActions } from "./appStore";
import type { CommandContext, CommandRegistry } from "./commands";
import { downloadBlob } from "../services/export/download";
import { openProducedInNewTab, openSourceInNewTab } from "../services/export/openInNewTab";
import { compileWithWorker } from "../services/export/compileUserscript";
import {
  UserscriptCompileError,
  buildCompiledUserscriptExport,
  buildUserscriptExport,
  hasMetadataBlock,
  isCompiledUserscriptName,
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

function activeIsCompiled(ctx: CommandContext): boolean {
  const file = activeScript(ctx);
  return file !== undefined && isCompiledUserscriptName(file.name);
}

/** Adds "(compiled)" for TypeScript and JSX files so nobody mistakes the output for the source. */
function compiledTitle(title: string): (ctx: CommandContext) => string {
  return (ctx) => (activeIsCompiled(ctx) ? `${title} (compiled)` : title);
}

const MODULE_WARNING =
  "The compiled script still has import or export statements. Userscript managers do not load modules, so it may not run there.";

function reportCompileFailure(ctx: CommandContext, err: unknown): void {
  const message = err instanceof UserscriptCompileError ? err.message : `Export failed: ${err instanceof Error ? err.message : String(err)}`;
  notificationActions.push(ctx.store, "error", `Could not compile for export. ${message}`);
}

/** Userscript export commands. Registered once from `registerCoreCommands`. */
export function registerUserscriptExportCommands(registry: CommandRegistry): void {
  const exportCommand = (id: string, title: string, kind: UserscriptExportKind, needsBlock: boolean) =>
    registry.register({
      id,
      title,
      category: "File",
      when: needsBlock ? activeScriptWithBlock : (ctx) => activeScript(ctx) !== undefined,
      displayTitle: compiledTitle(title),
      run: async (ctx) => {
        const file = activeScript(ctx);
        if (file === undefined) return;
        if (!isCompiledUserscriptName(file.name)) {
          const out = buildUserscriptExport(kind, file.name, file.content);
          if (out !== null) downloadBlob(out.filename, out.blob);
          return;
        }
        try {
          const out = await buildCompiledUserscriptExport(kind, file.name, file.content, compileWithWorker);
          if (out === null) return;
          downloadBlob(out.filename, out.blob);
          if (out.looksLikeModule) notificationActions.push(ctx.store, "warning", MODULE_WARNING);
        } catch (err) {
          reportCompileFailure(ctx, err);
        }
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
    displayTitle: compiledTitle("Open in New Tab"),
    // No await before the window opens: window.open must happen inside the click.
    run: (ctx) => {
      const file = activeScript(ctx);
      if (file === undefined) return;
      const blocked = () =>
        notificationActions.push(
          ctx.store,
          "warning",
          "The browser blocked the new tab. Allow pop-ups for this site, or download the file instead.",
          { label: "Download .user.js", commandId: "userscript.exportUserJs" },
        );
      if (!isCompiledUserscriptName(file.name)) {
        if (!openSourceInNewTab(file.content)) blocked();
        return;
      }
      let module = false;
      return openProducedInNewTab(async () => {
        const out = await buildCompiledUserscriptExport("userJs", file.name, file.content, compileWithWorker);
        if (out === null) throw new UserscriptCompileError("The metadata block is missing.");
        module = out.looksLikeModule;
        return out.text;
      }).then(
        (opened) => {
          if (!opened) blocked();
          else if (module) notificationActions.push(ctx.store, "warning", MODULE_WARNING);
        },
        (err) => reportCompileFailure(ctx, err),
      );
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
