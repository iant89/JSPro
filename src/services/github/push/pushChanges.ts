import type { ProjectSource } from "../../../types/project";
import { GitHubClient, type NewTreeEntry } from "../GitHubClient";
import { GitHubError } from "../errors";
import { MAX_FILES } from "../planImport";
import type { FileChange } from "./detectChanges";
import { repoPath } from "./detectChanges";

/** Files larger than this are stored as blobs first instead of inline in the tree request. */
export const INLINE_CONTENT_LIMIT = 900 * 1024;
const MAX_BRANCH_LENGTH = 200;

export type BranchState =
  | { state: "ok"; head: string }
  | { state: "moved"; head: string }
  /** `ref` is a tag, a commit SHA, or a branch that no longer exists. */
  | { state: "not-a-branch" };

/** Whether the imported ref is a branch still at the imported commit. Safe to call before showing the dialog. */
export async function checkBranch(client: GitHubClient, source: ProjectSource): Promise<BranchState> {
  const head = await client.getBranchHead(source.owner, source.repo, source.ref);
  if (head === null) return { state: "not-a-branch" };
  return head === source.commitSha ? { state: "ok", head } : { state: "moved", head };
}

/** Rules from git-check-ref-format, reduced to what a person can type. Returns a plain-words problem or null. */
export function branchNameProblem(name: string): string | null {
  const n = name;
  if (n.trim() === "") return "Enter a branch name.";
  if (n.length > MAX_BRANCH_LENGTH) return "That branch name is too long.";
  if (
    /[\s~^:?*[\\\x00-\x1f\x7f]/.test(n) ||
    n.includes("..") ||
    n.includes("@{") ||
    n.includes("//") ||
    n === "@" ||
    n.startsWith("/") ||
    n.endsWith("/") ||
    n.startsWith("-") ||
    n.endsWith(".") ||
    n.split("/").some((p) => p.startsWith(".") || p.endsWith(".lock"))
  ) {
    return "That is not a valid branch name. Avoid spaces and the characters ~ ^ : ? * [ \\ and the sequences .. and @{.";
  }
  return null;
}

export type PushTarget =
  /** Commit onto the imported branch. Refused with kind `moved` if it is no longer at the imported commit. */
  | { kind: "current" }
  /** Create a new branch at the new commit. Required when the branch moved or the ref is not a branch. */
  | { kind: "new"; name: string };

export interface PushRequest {
  source: ProjectSource;
  /** The changes the user ticked. */
  changes: readonly FileChange[];
  /** All known files after the push would apply, i.e. the manifest the project will keep. */
  baseline: readonly { path: string; sha: string }[];
  message: string;
  target: PushTarget;
  /** Open a pull request from the new branch. Needs `target.kind === "new"`. */
  openPullRequest?: boolean;
  signal?: AbortSignal;
  onStage?: (stage: PushStage) => void;
}

export type PushStage = "checking" | "uploading" | "committing" | "updating" | "pull-request";

export interface PushResult {
  commitSha: string;
  commitUrl: string;
  branch: string;
  pullRequest?: { number: number; url: string };
  /** Set when the commit and branch were created but GitHub would not open the pull request. */
  pullRequestError?: string;
  /** The project's new source: points at the new commit and branch, with an updated manifest. */
  source: ProjectSource;
}

const cancelled = () => new GitHubError("aborted", "The push was cancelled.");

/** Splits a commit message into pull request title (first line) and body (the rest). */
export function pullRequestText(message: string): { title: string; body: string } {
  const [first = "", ...rest] = message.trim().split("\n");
  return { title: first.trim().slice(0, 256), body: rest.join("\n").trim() };
}

/**
 * Creates a commit through the git data API and moves a branch to it. Never forces: if the branch
 * moved, the caller is told (kind `moved`) and can push to a new branch instead. Cancelling is
 * honoured until the branch is updated; objects left behind by a cancel are unreferenced and harmless.
 */
export async function pushChanges(client: GitHubClient, request: PushRequest): Promise<PushResult> {
  const { source, changes, signal } = request;
  const { owner, repo } = source;
  const stage = (s: PushStage) => request.onStage?.(s);
  const abortIfCancelled = () => {
    if (signal?.aborted === true) throw cancelled();
  };

  if (request.message.trim() === "") throw new GitHubError("invalid", "Write a commit message.");
  if (changes.length === 0) throw new GitHubError("invalid", "There are no changes to push.");
  if (changes.length > MAX_FILES) {
    throw new GitHubError("too-large", `This would push ${changes.length} changed files; the limit is ${MAX_FILES}. Untick some files and push in more than one commit.`);
  }
  if (request.openPullRequest === true && request.target.kind !== "new") {
    throw new GitHubError("invalid", "A pull request needs a new branch to open it from.");
  }
  if (request.target.kind === "new") {
    const problem = branchNameProblem(request.target.name);
    if (problem !== null) throw new GitHubError("invalid", problem);
  }

  stage("checking");
  abortIfCancelled();
  const state = await checkBranch(client, source);
  if (request.target.kind === "current" && state.state !== "ok") {
    throw new GitHubError(
      "moved",
      state.state === "moved"
        ? `The branch "${source.ref}" has new commits on GitHub that this project does not have. Push to a new branch and open a pull request instead.`
        : `"${source.ref}" is not a branch that exists on GitHub, so changes cannot be committed to it. Push to a new branch instead.`,
    );
  }

  const baseCommit = source.commitSha;
  const baseTree = await client.getCommitTree(owner, repo, baseCommit);
  const modes = await existingModes(client, source, changes);

  stage("uploading");
  const entries: NewTreeEntry[] = [];
  for (const c of changes) {
    abortIfCancelled();
    const path = repoPath(source, c.path);
    if (c.status === "deleted") {
      entries.push({ path, mode: modes.get(path) ?? "100644", type: "blob", sha: null });
      continue;
    }
    const content = c.content ?? "";
    const mode = modes.get(path) ?? "100644";
    if (new TextEncoder().encode(content).length > INLINE_CONTENT_LIMIT) {
      entries.push({ path, mode, type: "blob", sha: await client.createBlob(owner, repo, content) });
    } else {
      entries.push({ path, mode, type: "blob", content });
    }
  }

  stage("committing");
  abortIfCancelled();
  const tree = await client.createTree(owner, repo, baseTree, entries);
  const commitSha = await client.createCommit(owner, repo, request.message, tree, [baseCommit]);

  // Last point where cancelling is possible: after this the branch moves.
  abortIfCancelled();
  stage("updating");
  let branch: string;
  if (request.target.kind === "current") {
    branch = source.ref;
    await client.updateBranch(owner, repo, branch, commitSha);
  } else {
    branch = request.target.name;
    await client.createBranch(owner, repo, branch, commitSha);
  }

  let pullRequest: { number: number; url: string } | undefined;
  if (request.openPullRequest === true) {
    stage("pull-request");
    const text = pullRequestText(request.message);
    try {
      // Inside the try: the branch already moved, so a failure here must not hide that success.
      const base = state.state === "not-a-branch" ? (await client.getRepo(owner, repo)).defaultBranch : source.ref;
      pullRequest = await client.createPullRequest(owner, repo, { head: branch, base, title: text.title, body: text.body });
    } catch (e) {
      // The commit and branch exist; report that instead of losing the success.
      if (!(e instanceof GitHubError)) throw e;
      return {
        commitSha,
        commitUrl: commitUrl(owner, repo, commitSha),
        branch,
        source: nextSource(source, commitSha, branch, request.baseline, changes),
        ...pullRequestFailure(e),
      };
    }
  }

  const result: PushResult = {
    commitSha,
    commitUrl: commitUrl(owner, repo, commitSha),
    branch,
    source: nextSource(source, commitSha, branch, request.baseline, changes),
  };
  if (pullRequest !== undefined) result.pullRequest = pullRequest;
  return result;
}

function pullRequestFailure(e: GitHubError): { pullRequestError: string } {
  return { pullRequestError: e.message };
}

const commitUrl = (owner: string, repo: string, sha: string) =>
  `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit/${sha}`;

/** File modes in the base tree for paths being modified or deleted (keeps 100755 and friends). */
async function existingModes(client: GitHubClient, source: ProjectSource, changes: readonly FileChange[]): Promise<Map<string, string>> {
  const modes = new Map<string, string>();
  if (!changes.some((c) => c.status !== "added")) return modes;
  const tree = await client.loadTree(source.owner, source.repo, source.commitSha);
  const wanted = new Set(changes.filter((c) => c.status !== "added").map((c) => repoPath(source, c.path)));
  for (const e of tree) if (e.type === "blob" && wanted.has(e.path)) modes.set(e.path, e.mode);
  return modes;
}

function nextSource(
  source: ProjectSource,
  commitSha: string,
  branch: string,
  baseline: readonly { path: string; sha: string }[],
  changes: readonly FileChange[],
): ProjectSource {
  const files = new Map(baseline.map((f) => [f.path, f.sha]));
  for (const c of changes) {
    if (c.status === "deleted") files.delete(c.path);
    else files.set(c.path, c.sha!);
  }
  return {
    ...source,
    ref: branch,
    commitSha,
    files: Array.from(files, ([path, sha]) => ({ path, sha })),
  };
}
