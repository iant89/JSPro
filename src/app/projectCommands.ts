import type { CommandArgs, CommandContext, CommandRegistry } from "./commands";
import { notificationActions, projectDialogActions } from "./appStore";
import { ProjectServiceError } from "../services/files/ProjectService";
import { FileServiceError } from "../services/files/FileService";
import type { ProjectTemplate } from "../services/templates/types";
import { TEST_SUITE_PROJECT_NAME, loadTestSuiteTemplate } from "../services/templates/testSuite";
import type { FileId, ProjectId } from "../types/ids";
import type { ProjectAnalysisDefault } from "../types/diagnostics";
import type { Project } from "../types/project";

const DEFAULT_PROJECT_NAME = "Untitled project";

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** True when another project already uses `name` (case-insensitive). `exceptId` skips the project being renamed. */
export function projectNameTaken(projects: readonly Project[], name: string, exceptId?: ProjectId): boolean {
  return projects.some((p) => p.id !== exceptId && sameName(p.name, name));
}

/** "Untitled project", or "Untitled project (2)" and so on when that is taken. */
export function suggestProjectName(projects: readonly Project[], base = DEFAULT_PROJECT_NAME): string {
  if (!projectNameTaken(projects, base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!projectNameTaken(projects, candidate)) return candidate;
  }
}

/** Message for a failed project operation, or the generic storage one. */
function messageOf(error: unknown): string {
  if (error instanceof ProjectServiceError || error instanceof FileServiceError) return error.message;
  return "Could not save the change. Check storage and try again.";
}

/**
 * Creates a project from a template, opens it and its entry file. Returns an error message to show
 * in the dialog, or null on success. A project that fails half way is removed again.
 */
export async function createProjectFromTemplate(
  ctx: CommandContext,
  name: string,
  template: ProjectTemplate,
): Promise<string | null> {
  const workspace = ctx.workspace;
  if (workspace === undefined) return "No workspace is available.";
  const { projects, files, tabs } = workspace;
  if (projectNameTaken(projects.list(), name)) return "A project with that name already exists.";
  let created: Project | undefined;
  let entryId: FileId | undefined;
  try {
    created = await projects.create(name);
    const entries = template.files();
    // createFromPaths returns the files in entry order, so the entry is found without loading the project.
    const nodes = await files.createFromPaths(created.id, entries);
    const index = template.entryPath === null ? -1 : entries.findIndex((e) => e.path === template.entryPath);
    entryId = index >= 0 ? nodes[index]?.id : undefined;
    if (entryId !== undefined) await projects.setEntryFile(created.id, entryId);
  } catch (error) {
    // Rolled back before it was opened, so the current project stays active.
    if (created !== undefined) await projects.discard(created.id).catch(() => undefined);
    return messageOf(error);
  }
  try {
    await projects.open(created.id);
  } catch (error) {
    return messageOf(error);
  }
  if (entryId !== undefined) tabs.open(entryId);
  return null;
}

/** Opens a project and its entry file, if it has one. Unsaved edits in the current project are saved first. */
export async function openProject(ctx: CommandContext, id: ProjectId): Promise<string | null> {
  const workspace = ctx.workspace;
  if (workspace === undefined) return "No workspace is available.";
  try {
    await workspace.projects.open(id);
    const entry = workspace.projects.get(id)?.entryFileId ?? null;
    if (entry !== null && workspace.files.get(entry) !== undefined) workspace.tabs.open(entry);
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

/** Renames a project. Returns an error message for the dialog, or null on success. */
export async function renameProject(ctx: CommandContext, id: ProjectId, name: string): Promise<string | null> {
  const workspace = ctx.workspace;
  if (workspace === undefined) return "No workspace is available.";
  if (projectNameTaken(workspace.projects.list(), name, id)) return "A project with that name already exists.";
  try {
    await workspace.projects.rename(id, name);
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

/**
 * Deletes a project after the confirm gate. If it was the last one a fresh Starter project is
 * created, so the editor is never left without a project. Resolves false when declined or failed.
 */
export async function deleteProject(ctx: CommandContext, id: ProjectId): Promise<boolean> {
  const workspace = ctx.workspace;
  if (workspace === undefined) return false;
  const { projects } = workspace;
  try {
    const deleted = await projects.delete(id);
    if (deleted && projects.list().length === 0) {
      const starter = await projects.create("My First Project", { starter: true });
      await projects.open(starter.id);
      const entry = projects.get(starter.id)?.entryFileId ?? null;
      if (entry !== null) workspace.tabs.open(entry);
    }
    return deleted;
  } catch (error) {
    notificationActions.push(ctx.store, "error", messageOf(error));
    return false;
  }
}

/** Sets the analysis mode of the active project. Returns an error message, or null on success. */
export async function setAnalysisMode(ctx: CommandContext, mode: ProjectAnalysisDefault): Promise<string | null> {
  const workspace = ctx.workspace;
  const id = workspace?.projects.activeProjectId ?? null;
  if (workspace === undefined || id === null) return "No project is open.";
  try {
    await workspace.projects.setAnalysisMode(id, mode);
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

/**
 * Creates a fresh "JSPro Test Suite" project (a new copy every time, never overwriting one the user has
 * edited), opens it and its entry file. Returns an error message, or null on success.
 */
export async function loadTestSuite(ctx: CommandContext): Promise<string | null> {
  const workspace = ctx.workspace;
  if (workspace === undefined) return "No workspace is available.";
  let template: ProjectTemplate;
  try {
    template = await loadTestSuiteTemplate();
  } catch {
    return "Could not load the test suite. Check your connection and try again.";
  }
  const name = suggestProjectName(workspace.projects.list(), TEST_SUITE_PROJECT_NAME);
  return createProjectFromTemplate(ctx, name, template);
}

const isAnalysisMode = (v: unknown): v is ProjectAnalysisDefault => v === "javascript" || v === "javascript-checked";

function projectIdArg(args: CommandArgs | undefined): ProjectId | null {
  return typeof args?.projectId === "string" ? (args.projectId as ProjectId) : null;
}

const hasWorkspace = (ctx: CommandContext) => ctx.workspace !== undefined;

/**
 * Project commands. `project.new` and `project.open` open dialogs and appear in menus;
 * `project.rename`, `project.delete` and `project.setAnalysisMode` act on `args.projectId` (the switcher's ⋯ menu) and are hidden.
 */
export function registerProjectCommands(registry: CommandRegistry): void {
  registry.register({
    id: "project.new",
    title: "New Project…",
    category: "File",
    when: hasWorkspace,
    run: (ctx) => projectDialogActions.openDialog(ctx.store, "new-project"),
  });
  registry.register({
    id: "project.open",
    title: "Open Project…",
    category: "File",
    when: hasWorkspace,
    run: (ctx) => projectDialogActions.openDialog(ctx.store, "switcher"),
  });
  registry.register({
    id: "help.loadTestSuite",
    title: "Load Test Suite",
    category: "Help",
    when: hasWorkspace,
    run: async (ctx) => {
      const message = await loadTestSuite(ctx);
      if (message !== null) notificationActions.push(ctx.store, "error", message);
      else notificationActions.push(ctx.store, "info", "Opened the test suite. Press F5 to run it.");
    },
  });
  registry.register({
    id: "project.rename",
    title: "Rename Project",
    category: "File",
    hidden: true,
    when: (ctx, args) => hasWorkspace(ctx) && projectIdArg(args) !== null && typeof args?.name === "string",
    run: async (ctx, args) => {
      const id = projectIdArg(args);
      if (id === null || typeof args?.name !== "string") return;
      const message = await renameProject(ctx, id, args.name);
      if (message !== null) notificationActions.push(ctx.store, "error", message);
    },
  });
  registry.register({
    id: "project.setAnalysisMode",
    title: "Set Analysis Mode",
    category: "File",
    hidden: true,
    when: (ctx, args) => ctx.workspace?.projects.activeProjectId != null && isAnalysisMode(args?.mode),
    run: async (ctx, args) => {
      if (!isAnalysisMode(args?.mode)) return;
      const message = await setAnalysisMode(ctx, args.mode);
      if (message !== null) notificationActions.push(ctx.store, "error", message);
    },
  });
  registry.register({
    id: "project.delete",
    title: "Delete Project",
    category: "File",
    hidden: true,
    when: (ctx, args) => hasWorkspace(ctx) && projectIdArg(args) !== null,
    run: async (ctx, args) => {
      const id = projectIdArg(args);
      if (id !== null) await deleteProject(ctx, id);
    },
  });
}
