import type { GitHubClient } from "./GitHubClient";
import { GitHubError } from "./errors";
import { refCandidates, type ParsedRepoInput } from "./parseRepoInput";
import type { RepoInfo } from "./types";

export interface ResolvedTarget {
  repo: RepoInfo;
  ref: string;
  commitSha: string;
  subdir: string;
}

/**
 * Turns parsed input into a commit. Order: an explicit `ref` (from the branch picker) wins; else
 * the `/tree/…` URL (longest candidate ref first, at most five tries); else the default branch.
 */
export async function resolveTarget(
  client: GitHubClient,
  parsed: ParsedRepoInput,
  options: { ref?: string; subdir?: string } = {},
): Promise<ResolvedTarget> {
  const repo = await client.getRepo(parsed.owner, parsed.repo);
  if (options.ref !== undefined) {
    const commitSha = await client.resolveRef(parsed.owner, parsed.repo, options.ref);
    return { repo, ref: options.ref, commitSha, subdir: options.subdir ?? "" };
  }
  if (parsed.treeSegments.length === 0) {
    const commitSha = await client.resolveRef(parsed.owner, parsed.repo, repo.defaultBranch);
    return { repo, ref: repo.defaultBranch, commitSha, subdir: options.subdir ?? "" };
  }
  let last: unknown;
  for (const c of refCandidates(parsed)) {
    try {
      const commitSha = await client.resolveRef(parsed.owner, parsed.repo, c.ref);
      return { repo, ref: c.ref, commitSha, subdir: options.subdir ?? c.subdir };
    } catch (e) {
      // Only "no such ref" moves on to a shorter candidate.
      if (e instanceof GitHubError && e.kind === "not-found") {
        last = e;
        continue;
      }
      throw e;
    }
  }
  throw last instanceof GitHubError ? new GitHubError("not-found", "That branch, tag or commit was not found.") : last;
}
