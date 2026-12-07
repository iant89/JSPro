import type { CommandContext, CommandRegistry } from "./commands";
import { explorerActions, notificationActions, projectDialogActions, type NamePrompt } from "./appStore";
import { FileServiceError } from "../services/files/FileService";
import type { FileId } from "../types/ids";

/** True when a project is open and file operations can run. */
function hasProject(ctx: CommandContext): boolean {
  return ctx.workspace?.files.activeProjectId != null;
}

function selectedNode(ctx: CommandContext) {
  const id = ctx.store.getState().explorer.selectedId;
  return id === null ? undefined : ctx.workspace?.files.getNode(id);
}

/** New items go into the selected folder, next to the selected file, or at the project root. */
export function parentForNew(ctx: CommandContext): FileId | null {
  const node = selectedNode(ctx);
  if (node === undefined) return null;
  return node.kind === "folder" ? node.id : node.parentId;
}

/**
 * Creates a file (optionally with template content), selects it and opens a tab. Returns an
 * error message to show inline (bad name, duplicate, storage failure), or null on success.
 * Closes the New File chooser on success.
 */
export async function submitNewFile(
  ctx: CommandContext,
  parentId: FileId | null,
  name: string,
  content = "",
): Promise<string | null> {
  const files = ctx.workspace?.files;
  const projectId = files?.activeProjectId ?? null;
  if (files === undefined || projectId === null) return "No project is open.";
  try {
    const node = await files.createFile(projectId, parentId, name, content);
    explorerActions.select(ctx.store, node.id);
    ctx.workspace?.tabs.open(node.id);
    projectDialogActions.closeNewFile(ctx.store);
    return null;
  } catch (error) {
    if (error instanceof FileServiceError) return error.message;
    return "Could not save the change. Check storage and try again.";
  }
}

/**
 * Applies a submitted name for a pending prompt. Returns an error message to show in the
 * dialog (bad name, duplicate), or null on success. Storage failures are reported by the
 * IndexedDBService as notifications and reported here too so the dialog stays open.
 */
export async function submitNamePrompt(ctx: CommandContext, prompt: NamePrompt, name: string): Promise<string | null> {
  const files = ctx.workspace?.files;
  const projectId = files?.activeProjectId ?? null;
  if (files === undefined || projectId === null) return "No project is open.";
  try {
    if (prompt.mode === "rename") {
      await files.rename(prompt.nodeId, name);
    } else if (prompt.mode === "new-file") {
      const node = await files.createFile(projectId, prompt.parentId, name);
      explorerActions.select(ctx.store, node.id);
      ctx.workspace?.tabs.open(node.id);
    } else {
      const node = await files.createFolder(projectId, prompt.parentId, name);
      explorerActions.select(ctx.store, node.id);
    }
    explorerActions.setNamePrompt(ctx.store, null);
    return null;
  } catch (error) {
    if (error instanceof FileServiceError) return error.message;
    return "Could not save the change. Check storage and try again.";
  }
}

/** File-menu commands for the Explorer. The Explorer's rows and ⋯ menus dispatch these same ids. */
export function registerFileCommands(registry: CommandRegistry): void {
  registry.register({
    id: "file.newFile",
    title: "New File",
    category: "File",
    when: hasProject,
    run: (ctx) => projectDialogActions.openNewFile(ctx.store, parentForNew(ctx)),
  });
  registry.register({
    id: "file.newFolder",
    title: "New Folder",
    category: "File",
    when: hasProject,
    run: (ctx) => explorerActions.setNamePrompt(ctx.store, { mode: "new-folder", parentId: parentForNew(ctx) }),
  });
  registry.register({
    id: "file.rename",
    title: "Rename",
    category: "File",
    when: (ctx) => selectedNode(ctx) !== undefined,
    run: (ctx) => {
      const node = selectedNode(ctx);
      if (node !== undefined) explorerActions.setNamePrompt(ctx.store, { mode: "rename", nodeId: node.id });
    },
  });
  registry.register({
    id: "file.delete",
    title: "Delete",
    category: "File",
    when: (ctx) => selectedNode(ctx) !== undefined,
    run: async (ctx) => {
      const node = selectedNode(ctx);
      if (node === undefined || ctx.workspace === undefined) return;
      try {
        // FileService asks the registered confirmation handler first; no handler means declined.
        const deleted = await ctx.workspace.files.delete(node.id);
        if (deleted) explorerActions.select(ctx.store, null);
      } catch (error) {
        if (error instanceof FileServiceError) notificationActions.push(ctx.store, "error", error.message);
        // Storage errors were already reported by IndexedDBService.
      }
    },
  });
}
