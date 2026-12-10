import type { FileService } from "../files/FileService";
import { MAX_PROJECT_NAME_LENGTH, type ProjectService } from "../files/ProjectService";
import type { Project } from "../../types/project";
import { downloadPlan, type DownloadOptions } from "./download";
import { GitHubError } from "./errors";
import type { ImportPlan, SkippedFile } from "./types";

export const ENTRY_CANDIDATES = [
  "index.ts",
  "main.ts",
  "src/index.ts",
  "src/main.ts",
  "index.js",
  "main.js",
  "src/index.js",
  "src/main.js",
] as const;

export interface ImportRepositoryRequest extends DownloadOptions {
  plan: ImportPlan;
  /** The ref the user chose (branch or tag name), recorded in `Project.source`. */
  ref: string;
  /** Defaults to the repository name. Always made unique among existing projects. */
  projectName?: string;
  now?: () => number;
}

export interface ImportRepositoryResult {
  project: Project;
  importedCount: number;
  skipped: SkippedFile[];
  /** Path of the entry file that was set, or null. */
  entryPath: string | null;
}

/** `name`, then `name (2)`, `name (3)`… compared without case. */
export function uniqueProjectName(base: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  const root = base.trim().slice(0, MAX_PROJECT_NAME_LENGTH - 6) || "Imported project";
  let name = root;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${root} (${n})`;
  return name;
}

/**
 * Downloads a planned import and builds a new project from it. It never merges into an existing
 * project. Files are downloaded before the project is created; if anything after creation fails, or
 * the import is cancelled, the half-made project is deleted again.
 */
export async function importRepository(
  services: { projects: ProjectService; files: FileService },
  request: ImportRepositoryRequest,
): Promise<ImportRepositoryResult> {
  const { plan, signal } = request;
  const { files, skipped: lateSkipped } = await downloadPlan(plan, request);
  if (files.length === 0) {
    throw new GitHubError("empty", "There are no importable files here. JSPro imports .js, .mjs, .cjs, .ts, .tsx, .jsx, .html, .css and .json files.");
  }
  const cancelled = () => signal?.aborted === true;
  if (cancelled()) throw new GitHubError("aborted", "The import was cancelled.");

  const name = uniqueProjectName(
    request.projectName ?? plan.repo,
    services.projects.list().map((p) => p.name),
  );
  const t = (request.now ?? Date.now)();
  const shaByPath = new Map(plan.entries.map((e) => [e.path, e.blobSha]));
  const manifest = files.map((f) => ({ path: f.path, sha: shaByPath.get(f.path)! }));
  const created = await services.projects.create(name, {
    source: {
      kind: "github",
      owner: plan.owner,
      repo: plan.repo,
      ref: request.ref,
      commitSha: plan.commitSha,
      path: plan.subdir,
      importedAt: t,
      files: manifest,
    },
  });
  try {
    const nodes = await services.files.createFromPaths(created.id, files);
    if (cancelled()) throw new GitHubError("aborted", "The import was cancelled.");
    const paths = new Set(files.map((f) => f.path));
    const entryPath = ENTRY_CANDIDATES.find((c) => paths.has(c)) ?? null;
    if (entryPath !== null) {
      const index = files.findIndex((f) => f.path === entryPath);
      await services.projects.setEntryFile(created.id, nodes[index]!.id);
    }
    return {
      project: services.projects.get(created.id) ?? created,
      importedCount: files.length,
      skipped: [...plan.skipped, ...lateSkipped],
      entryPath,
    };
  } catch (e) {
    await services.projects.discard(created.id).catch(() => undefined);
    throw e;
  }
}
