export interface RepoInfo {
  owner: string;
  repo: string;
  defaultBranch: string;
  private: boolean;
  /** Repository size in KB, as reported by GitHub. */
  sizeKb: number;
}

export interface TreeEntry {
  path: string;
  mode: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  /** Epoch ms. */
  resetAt: number;
}

export interface PlanEntry {
  /** Path inside the new project (re-rooted at the subfolder). */
  path: string;
  /** Path in the repository. */
  sourcePath: string;
  blobSha: string;
  size: number;
}

export interface SkippedFile {
  name: string;
  reason: string;
}

export interface ImportPlan {
  owner: string;
  repo: string;
  commitSha: string;
  subdir: string;
  entries: PlanEntry[];
  skipped: SkippedFile[];
  totals: { files: number; bytes: number };
}

export interface DownloadedFile {
  path: string;
  content: string;
}
