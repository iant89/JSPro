import { gitActions } from "./appStore";
import type { CommandContext, CommandRegistry } from "./commands";

const isOnline = () => typeof navigator === "undefined" || navigator.onLine;

/** The active project, when it came from a GitHub import (only those can be pushed). */
export function activeGitHubSource(ctx: CommandContext) {
  const projects = ctx.workspace?.projects;
  const id = projects?.activeProjectId ?? null;
  return id === null ? undefined : projects?.get(id)?.source;
}

/**
 * Commit & Push. Enabled for GitHub-sourced projects while online; the dialog itself is a lazy chunk
 * mounted by CommitPushMount and explains anything that goes wrong while it is open.
 */
export function registerGitCommands(registry: CommandRegistry): void {
  registry.register({
    id: "git.commitPush",
    title: "Commit & Push…",
    category: "File",
    when: (ctx) => activeGitHubSource(ctx)?.kind === "github" && isOnline(),
    run: (ctx) => gitActions.setPushDialogOpen(ctx.store, true),
  });
}
