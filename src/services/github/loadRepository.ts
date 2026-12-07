import type { GitHubClient } from "./GitHubClient";
import type { ParsedRepoInput } from "./parseRepoInput";
import { resolveTarget, type ResolvedTarget } from "./resolveTarget";
import type { RateLimitInfo, TreeEntry } from "./types";

export interface LoadedRepository extends ResolvedTarget {
  tree: TreeEntry[];
  /** Branch names GitHub listed (first 100 only). Empty when the list could not be read. */
  branches: string[];
  rateLimit: RateLimitInfo | null;
}

/**
 * Everything the import dialog needs before it can show a preview: the repo, the commit the chosen
 * ref points at, its full tree and the branch names. A ref the user typed wins over the default
 * branch. The branch list is only a suggestion (GitHub returns the first 100), so a failure to read
 * it is ignored; every other failure is thrown as a `GitHubError`.
 */
export async function loadRepository(
  client: GitHubClient,
  parsed: ParsedRepoInput,
  options: { ref?: string; subdir?: string; branches?: string[] } = {},
): Promise<LoadedRepository> {
  const target = await resolveTarget(client, parsed, {
    ...(options.ref !== undefined ? { ref: options.ref } : {}),
    ...(options.subdir !== undefined ? { subdir: options.subdir } : {}),
  });
  const tree = await client.loadTree(parsed.owner, parsed.repo, target.commitSha);
  let branches = options.branches ?? [];
  if (options.branches === undefined) {
    branches = await client.listBranches(parsed.owner, parsed.repo).catch(() => []);
  }
  return { ...target, tree, branches, rateLimit: client.rateLimit };
}
