import { decodeSource, NotUtf8Error } from "../export/sourceCodec";
import { GitHubClient } from "./GitHubClient";
import { GitHubError } from "./errors";
import type { DownloadedFile, ImportPlan, PlanEntry, SkippedFile } from "./types";

export const DOWNLOAD_CONCURRENCY = 6;
const LFS_POINTER = "version https://git-lfs.github.com/spec/v1";

export interface DownloadOptions {
  /** Session-only token: switches downloads to the blobs API on api.github.com. */
  token?: string;
  /** The injected `fetch` adds the credential itself (the vault worker does), so there is no token string here. */
  authenticated?: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  fetch?: typeof fetch;
}

export interface DownloadResult {
  files: DownloadedFile[];
  /** Files found to be unimportable only after download (binary, Git LFS pointers). */
  skipped: SkippedFile[];
}

/**
 * The single place that decides how a file's bytes are fetched, so switching strategy is one change:
 * public imports use raw.githubusercontent.com pinned to the commit; token imports use the blobs API.
 */
function fetchBytes(client: GitHubClient, plan: ImportPlan, entry: PlanEntry): Promise<Uint8Array> {
  return client.hasToken
    ? client.getBlobBytes(plan.owner, plan.repo, entry.blobSha)
    : client.getRawBytes(plan.owner, plan.repo, plan.commitSha, entry.sourcePath);
}

/** Downloads every planned file (six at a time). Text is stored exactly as received: BOM and line endings kept. */
export async function downloadPlan(plan: ImportPlan, options: DownloadOptions = {}): Promise<DownloadResult> {
  const inner = new AbortController();
  const outer = options.signal;
  const onOuterAbort = () => inner.abort();
  if (outer?.aborted === true) inner.abort();
  else outer?.addEventListener("abort", onOuterAbort, { once: true });
  const client = new GitHubClient({
    ...(options.token !== undefined ? { token: options.token } : {}),
    ...(options.authenticated === true ? { authenticated: true } : {}),
    ...(options.fetch !== undefined ? { fetch: options.fetch } : {}),
    signal: inner.signal,
  });

  const results: ({ file: DownloadedFile } | { skip: SkippedFile } | undefined)[] = new Array(plan.entries.length);
  let next = 0;
  let done = 0;
  let failure: unknown;

  const worker = async () => {
    while (failure === undefined) {
      const i = next++;
      if (i >= plan.entries.length) return;
      const entry = plan.entries[i]!;
      try {
        const bytes = await fetchBytes(client, plan, entry);
        let content: string | null = null;
        try {
          content = decodeSource(bytes);
        } catch (e) {
          if (!(e instanceof NotUtf8Error)) throw e;
        }
        if (content === null) {
          results[i] = { skip: { name: entry.path, reason: "not a UTF-8 text file, so it cannot be imported without changing it" } };
        } else if (content.startsWith(LFS_POINTER)) {
          results[i] = { skip: { name: entry.path, reason: "Git LFS file (only a pointer is stored in the repository)" } };
        } else {
          results[i] = { file: { path: entry.path, content } };
        }
        options.onProgress?.(++done, plan.entries.length);
      } catch (e) {
        if (failure === undefined) {
          failure = e;
          inner.abort(); // stop the other downloads
        }
        return;
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, plan.entries.length) }, worker));
  } finally {
    outer?.removeEventListener("abort", onOuterAbort);
  }
  if (outer?.aborted === true) throw new GitHubError("aborted", "The import was cancelled.");
  if (failure !== undefined) throw failure instanceof GitHubError ? failure : new GitHubError("network", "The request to GitHub failed. Check your connection and try again.");

  const files: DownloadedFile[] = [];
  const skipped: SkippedFile[] = [];
  for (const r of results) {
    if (r === undefined) continue;
    if ("file" in r) files.push(r.file);
    else skipped.push(r.skip);
  }
  return { files, skipped };
}
