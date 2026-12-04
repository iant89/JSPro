import type { FileId } from "../types/ids";
import type { CommandArgs, CommandRegistry } from "./commands";

function fileIdArg(args: CommandArgs | undefined): FileId | null {
  const id = args?.["fileId"];
  return typeof id === "string" && id !== "" ? (id as FileId) : null;
}

/**
 * Tab and save commands. UI controls (tabs, the explorer, the empty-state file list) dispatch these ids;
 * menus and shortcuts reach the same behavior. Commands with a `fileId` argument are `hidden` from menus.
 */
export function registerTabCommands(registry: CommandRegistry): void {
  registry.register({
    id: "editor.openFile",
    title: "Open File",
    category: "File",
    hidden: true,
    when: (ctx, args) => ctx.workspace !== undefined && fileIdArg(args) !== null,
    run: (ctx, args) => {
      const id = fileIdArg(args);
      if (id !== null) ctx.workspace?.tabs.open(id);
    },
  });
  registry.register({
    id: "editor.activateTab",
    title: "Switch Tab",
    category: "View",
    hidden: true,
    when: (ctx, args) => ctx.workspace !== undefined && fileIdArg(args) !== null,
    run: (ctx, args) => {
      const id = fileIdArg(args);
      if (id !== null) ctx.workspace?.tabs.activate(id);
    },
  });
  registry.register({
    id: "editor.closeTab",
    title: "Close Tab",
    category: "File",
    hidden: true,
    when: (ctx, args) => ctx.workspace !== undefined && (fileIdArg(args) ?? ctx.store.getState().workspace.activeFileId) !== null,
    run: async (ctx, args) => {
      const id = fileIdArg(args) ?? ctx.store.getState().workspace.activeFileId;
      if (id !== null) await ctx.workspace?.tabs.close(id);
    },
  });
  registry.register({
    id: "editor.closeActiveTab",
    title: "Close Tab",
    category: "File",
    shortcut: "Alt+W",
    when: (ctx) => ctx.workspace !== undefined && ctx.store.getState().workspace.activeFileId !== null,
    run: async (ctx) => {
      const id = ctx.store.getState().workspace.activeFileId;
      if (id !== null) await ctx.workspace?.tabs.close(id);
    },
  });
  registry.register({
    id: "editor.nextTab",
    title: "Next Tab",
    category: "View",
    when: (ctx) => ctx.workspace !== undefined && ctx.store.getState().workspace.openFileIds.length > 1,
    run: (ctx) => ctx.workspace?.tabs.cycle(1),
  });
  registry.register({
    id: "editor.previousTab",
    title: "Previous Tab",
    category: "View",
    when: (ctx) => ctx.workspace !== undefined && ctx.store.getState().workspace.openFileIds.length > 1,
    run: (ctx) => ctx.workspace?.tabs.cycle(-1),
  });
  registry.register({
    id: "file.save",
    title: "Save",
    category: "File",
    shortcut: "Mod+S",
    when: (ctx) => ctx.workspace !== undefined && ctx.store.getState().workspace.activeFileId !== null,
    run: async (ctx) => {
      const id = ctx.store.getState().workspace.activeFileId;
      if (id !== null) await ctx.workspace?.tabs.save(id);
    },
  });
}
