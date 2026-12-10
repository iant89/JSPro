import type { ProjectSource } from "../../../types/project";
import { GitHubClient } from "../GitHubClient";
import { cleanSubdir, planImport } from "../planImport";
import { gitBlobSha } from "./gitBlobSha";

export interface LocalFile {
  /** Path relative to the project root. */
  path: string;
  content: string;
}

export type ChangeStatus = "added" | "modified" | "deleted";

export interface FileChange {
  path: string;
  status: ChangeStatus;
  /** Present for added and modified files. */
  content?: string;
  /** Blob SHA of the new content (added and modified). */
  sha?: string;
  /** Whether the file is ticked by default. Fallback deletions are not. */
  defaultChecked: boolean;
}

export interface Baseline {
  files: { path: string; sha: string }[];
  /** True when rebuilt from the repository tree because the project has no manifest (imported before push existed). */
  fallback: boolean;
}

/**
 * The baseline for "what changed": the manifest recorded at import, or for older projects the tree
 * at the imported commit filtered by the same rules as import. Files skipped at import are never in
 * either, so they are never reported as deleted.
 */
export async function loadBaseline(client: GitHubClient, source: ProjectSource): Promise<Baseline> {
  if (source.files !== undefined) return { files: source.files, fallback: false };
  const tree = await client.loadTree(source.owner, source.repo, source.commitSha);
  const plan = planImport(tree, { owner: source.owner, repo: source.repo, commitSha: source.commitSha }, { subdir: source.path });
  return { files: plan.entries.map((e) => ({ path: e.path, sha: e.blobSha })), fallback: true };
}

/** Compares local files with the baseline by git blob SHA. Result is sorted by path. */
export async function detectChanges(local: readonly LocalFile[], baseline: Baseline): Promise<FileChange[]> {
  const base = new Map(baseline.files.map((f) => [f.path, f.sha]));
  const seen = new Set<string>();
  const out: FileChange[] = [];
  for (const f of local) {
    seen.add(f.path);
    const sha = await gitBlobSha(f.content);
    const before = base.get(f.path);
    if (before === undefined) out.push({ path: f.path, status: "added", content: f.content, sha, defaultChecked: true });
    else if (before !== sha) out.push({ path: f.path, status: "modified", content: f.content, sha, defaultChecked: true });
  }
  for (const f of baseline.files) {
    if (!seen.has(f.path)) out.push({ path: f.path, status: "deleted", defaultChecked: !baseline.fallback });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The repository path of a project path (adds the imported subfolder). */
export function repoPath(source: Pick<ProjectSource, "path">, path: string): string {
  const sub = cleanSubdir(source.path);
  return sub === "" ? path : `${sub}/${path}`;
}
