import { formatResetTime, GitHubError, type GitHubErrorKind } from "./errors";
import type { RateLimitInfo, RepoInfo, TreeEntry } from "./types";

const API_ORIGIN = "https://api.github.com";
const RAW_ORIGIN = "https://raw.githubusercontent.com";

export interface GitHubClientOptions {
  /** Session-only token. Sent only as an Authorization header to api.github.com. */
  token?: string;
  /**
   * The injected `fetch` adds the Authorization header itself (the credential vault's worker does),
   * so no token string exists here. Counts as "has a token" for hints and for the blobs API.
   */
  authenticated?: boolean;
  /** Message for a cancelled request. Defaults to the import wording. */
  cancelledMessage?: string;
  signal?: AbortSignal;
  /** Defaults to the global `fetch` at call time. */
  fetch?: typeof fetch;
}

const repoPath = (owner: string, repo: string) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

interface WriteContext {
  owner: string;
  repo: string;
  /** Plain-words message for a 422 from this call. */
  unprocessable?: string;
  /** Error kind for a 422 from this call (default `conflict`). */
  unprocessableKind?: GitHubErrorKind;
  /**
   * The request runs to completion even if the signal aborts: once a ref update is sent, aborting
   * the fetch would only hide whether GitHub applied it.
   */
  uncancellable?: boolean;
}

export interface NewTreeEntry {
  path: string;
  mode: string;
  type: "blob";
  /** Inline UTF-8 text. Exactly one of `content` and `sha` is given (`sha: null` deletes the path). */
  content?: string;
  sha?: string | null;
}

const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export class GitHubClient {
  private readonly token: string | undefined;
  private readonly signal: AbortSignal | undefined;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly authenticated: boolean;
  private readonly cancelledMessage: string;
  /** Rate limit headers from the latest API response, when GitHub sent them. */
  rateLimit: RateLimitInfo | null = null;

  constructor(options: GitHubClientOptions = {}) {
    const t = options.token?.trim();
    this.token = t === undefined || t === "" ? undefined : t;
    this.signal = options.signal;
    this.fetchImpl = options.fetch;
    this.authenticated = options.authenticated === true;
    this.cancelledMessage = options.cancelledMessage ?? "The import was cancelled.";
  }

  get hasToken(): boolean {
    return this.token !== undefined || this.authenticated;
  }

  async getRepo(owner: string, repo: string): Promise<RepoInfo> {
    const body = await this.apiJson<{ default_branch: string; private: boolean; size?: number }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
    return { owner, repo, defaultBranch: body.default_branch, private: body.private, sizeKb: body.size ?? 0 };
  }

  async listBranches(owner: string, repo: string): Promise<string[]> {
    const body = await this.apiJson<{ name: string }[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
    );
    return body.map((b) => b.name);
  }

  /** Commit SHA a branch, tag or SHA points at. Throws `not-found` when the ref does not exist. */
  async resolveRef(owner: string, repo: string, ref: string): Promise<string> {
    const res = await this.api(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encPath(ref)}`,
      "application/vnd.github.sha",
    );
    const sha = (await this.read(() => res.text())).trim();
    if (!/^[0-9a-f]{40,64}$/i.test(sha)) throw new GitHubError("network", "GitHub sent a reply the app could not read.");
    return sha;
  }

  /** The whole tree at a commit. A truncated tree is refused. */
  async loadTree(owner: string, repo: string, commitSha: string): Promise<TreeEntry[]> {
    const body = await this.apiJson<{ tree: TreeEntry[]; truncated: boolean }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
    );
    if (body.truncated) {
      throw new GitHubError("truncated", "This repository is too large to list in one request. Choose a subfolder to import instead.");
    }
    return body.tree;
  }

  /** File bytes through the blobs API (used with a token; the token only ever goes to api.github.com). */
  async getBlobBytes(owner: string, repo: string, blobSha: string): Promise<Uint8Array> {
    const body = await this.apiJson<{ content: string; encoding: string }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(blobSha)}`,
    );
    if (body.encoding !== "base64") throw new GitHubError("network", "GitHub sent a file in a format the app could not read.");
    const bin = atob(body.content);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** File bytes from raw.githubusercontent.com, pinned to a commit. No token, no API quota. */
  async getRawBytes(owner: string, repo: string, commitSha: string, path: string): Promise<Uint8Array> {
    const url = `${RAW_ORIGIN}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(commitSha)}/${encPath(path)}`;
    const res = await this.send(url, { Accept: "*/*" });
    const buf = await this.read(() => res.arrayBuffer());
    return new Uint8Array(buf);
  }

  /** Commit SHA a branch points at, or null when `refs/heads/{branch}` does not exist. */
  async getBranchHead(owner: string, repo: string, branch: string): Promise<string | null> {
    try {
      const body = await this.apiJson<{ object: { sha: string } }>(`${repoPath(owner, repo)}/git/ref/heads/${encPath(branch)}`);
      return body.object.sha;
    } catch (e) {
      if (e instanceof GitHubError && e.kind === "not-found") return null;
      throw e;
    }
  }

  /** The tree SHA of a commit. */
  async getCommitTree(owner: string, repo: string, commitSha: string): Promise<string> {
    const body = await this.apiJson<{ tree: { sha: string } }>(`${repoPath(owner, repo)}/git/commits/${encodeURIComponent(commitSha)}`);
    return body.tree.sha;
  }

  /** Stores UTF-8 text as a blob (for files too large to send inline in a tree). */
  async createBlob(owner: string, repo: string, content: string): Promise<string> {
    const body = await this.writeJson<{ sha: string }>("POST", `${repoPath(owner, repo)}/git/blobs`, { content, encoding: "utf-8" }, { owner, repo });
    return body.sha;
  }

  async createTree(owner: string, repo: string, baseTree: string, tree: NewTreeEntry[]): Promise<string> {
    const body = await this.writeJson<{ sha: string }>("POST", `${repoPath(owner, repo)}/git/trees`, { base_tree: baseTree, tree }, { owner, repo });
    return body.sha;
  }

  async createCommit(owner: string, repo: string, message: string, tree: string, parents: string[]): Promise<string> {
    const body = await this.writeJson<{ sha: string }>("POST", `${repoPath(owner, repo)}/git/commits`, { message, tree, parents }, { owner, repo });
    return body.sha;
  }

  /** Moves a branch to a commit. Never forced: a non-fast-forward is refused with kind `conflict`. */
  async updateBranch(owner: string, repo: string, branch: string, sha: string): Promise<void> {
    await this.writeJson("PATCH", `${repoPath(owner, repo)}/git/refs/heads/${encPath(branch)}`, { sha, force: false }, {
      owner,
      repo,
      uncancellable: true,
      // A non-fast-forward means someone pushed in between: the same case as a moved branch.
      unprocessableKind: "moved",
      unprocessable: "The branch changed on GitHub while you were pushing, or it is protected and does not accept direct pushes. Push to a new branch and open a pull request instead.",
    });
  }

  async createBranch(owner: string, repo: string, branch: string, sha: string): Promise<void> {
    await this.writeJson("POST", `${repoPath(owner, repo)}/git/refs`, { ref: `refs/heads/${branch}`, sha }, {
      owner,
      repo,
      uncancellable: true,
      unprocessable: `A branch named "${branch}" already exists. Choose another name.`,
    });
  }

  async createPullRequest(owner: string, repo: string, input: { head: string; base: string; title: string; body: string }): Promise<{ number: number; url: string }> {
    const body = await this.writeJson<{ number: number; html_url: string }>("POST", `${repoPath(owner, repo)}/pulls`, input, {
      owner,
      repo,
      unprocessable: "GitHub would not open the pull request (there may be nothing to compare, or one is already open for this branch).",
    });
    return { number: body.number, url: body.html_url };
  }

  private async writeJson<T = unknown>(method: "POST" | "PATCH", path: string, payload: unknown, ctx: WriteContext): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    };
    if (this.token !== undefined) headers.Authorization = `Bearer ${this.token}`;
    const res = await this.send(`${API_ORIGIN}${path}`, headers, { method, body: JSON.stringify(payload), write: ctx });
    return this.read(() => res.json() as Promise<T>);
  }

  private async apiJson<T>(path: string): Promise<T> {
    const res = await this.api(path, "application/vnd.github+json");
    return this.read(() => res.json() as Promise<T>);
  }

  private api(path: string, accept: string): Promise<Response> {
    const headers: Record<string, string> = { Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
    if (this.token !== undefined) headers.Authorization = `Bearer ${this.token}`;
    return this.send(`${API_ORIGIN}${path}`, headers);
  }

  private async read<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      throw this.toError(e);
    }
  }

  private toError(e: unknown): GitHubError {
    if (e instanceof GitHubError) return e;
    if (this.signal?.aborted === true || (e instanceof DOMException && e.name === "AbortError")) {
      return new GitHubError("aborted", this.cancelledMessage);
    }
    // A CORS-blocked request looks the same as being offline, so the message does not guess.
    return new GitHubError("network", "The request to GitHub failed. Check your connection and try again.");
  }

  private async send(
    url: string,
    headers: Record<string, string>,
    init: { method?: "GET" | "POST" | "PATCH"; body?: string; write?: WriteContext } = {},
  ): Promise<Response> {
    const cancellable = init.write?.uncancellable !== true;
    if (cancellable && this.signal?.aborted === true) throw new GitHubError("aborted", this.cancelledMessage);
    const f = this.fetchImpl ?? globalThis.fetch.bind(globalThis);
    let res: Response;
    try {
      res = await f(url, {
        method: init.method ?? "GET",
        headers,
        ...(init.body !== undefined ? { body: init.body } : {}),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        mode: "cors",
        ...(cancellable && this.signal !== undefined ? { signal: this.signal } : {}),
      });
    } catch (e) {
      throw this.toError(e);
    }
    if (url.startsWith(API_ORIGIN)) this.noteRateLimit(res);
    if (res.ok) return res;
    throw this.statusError(res, init.write);
  }

  private noteRateLimit(res: Response): void {
    const limit = Number(res.headers.get("x-ratelimit-limit"));
    const remaining = Number(res.headers.get("x-ratelimit-remaining"));
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    if (res.headers.get("x-ratelimit-remaining") !== null && Number.isFinite(remaining) && Number.isFinite(reset)) {
      this.rateLimit = { limit: Number.isFinite(limit) ? limit : 0, remaining, resetAt: reset * 1000 };
    }
  }

  private statusError(res: Response, write?: WriteContext): GitHubError {
    const s = res.status;
    const limited = s === 429 || (s === 403 && res.headers.get("x-ratelimit-remaining") === "0");
    if (write !== undefined && !limited) {
      if (s === 403 || s === 404) {
        return new GitHubError(
          "forbidden",
          `This token cannot write to ${write.owner}/${write.repo}. A fine-grained token needs Contents: read and write (and Pull requests: read and write to open a pull request); a classic token needs the repo scope. For an organization's repository the token may also need SSO authorization.`,
        );
      }
      if (s === 409) return new GitHubError("empty", "This repository is empty, so there is nothing to push to yet. Make a first commit on GitHub, then import it again.");
      if (s === 422) return new GitHubError(write.unprocessableKind ?? "conflict", write.unprocessable ?? "GitHub did not accept the change.");
    }
    if (s === 404) {
      return new GitHubError(
        "not-found",
        !this.hasToken
          ? "Not found, or private: add a token to import a private repository."
          : "Not found, or the token cannot access it.",
      );
    }
    if (s === 422) return new GitHubError("not-found", "That branch, tag or commit was not found.");
    if (s === 401) return new GitHubError("unauthorized", "GitHub did not accept that token. Check it and try again.");
    const resetHeader = Number(res.headers.get("x-ratelimit-reset"));
    const resetAt = Number.isFinite(resetHeader) && resetHeader > 0 ? resetHeader * 1000 : undefined;
    if (s === 429 || (s === 403 && res.headers.get("x-ratelimit-remaining") === "0")) {
      const resets = resetAt !== undefined ? ` It resets at ${formatResetTime(resetAt)}.` : " Try again later.";
      const hint = !this.hasToken ? " Adding a token raises the limit." : "";
      return new GitHubError("rate-limited", `GitHub's request limit has been reached.${resets}${hint}`, resetAt !== undefined ? { resetAt } : {});
    }
    if (s === 403) {
      return new GitHubError("forbidden", "GitHub refused the request. You may be sending requests too fast (wait a minute and retry), or the token may lack access to this repository or need SSO authorization.");
    }
    return new GitHubError("network", `GitHub replied with an error (${s}).`);
  }
}
