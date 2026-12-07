import { formatResetTime, GitHubError } from "./errors";
import type { RateLimitInfo, RepoInfo, TreeEntry } from "./types";

const API_ORIGIN = "https://api.github.com";
const RAW_ORIGIN = "https://raw.githubusercontent.com";

export interface GitHubClientOptions {
  /** Session-only token. Sent only as an Authorization header to api.github.com. */
  token?: string;
  signal?: AbortSignal;
  /** Defaults to the global `fetch` at call time. */
  fetch?: typeof fetch;
}

const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export class GitHubClient {
  private readonly token: string | undefined;
  private readonly signal: AbortSignal | undefined;
  private readonly fetchImpl: typeof fetch | undefined;
  /** Rate limit headers from the latest API response, when GitHub sent them. */
  rateLimit: RateLimitInfo | null = null;

  constructor(options: GitHubClientOptions = {}) {
    const t = options.token?.trim();
    this.token = t === undefined || t === "" ? undefined : t;
    this.signal = options.signal;
    this.fetchImpl = options.fetch;
  }

  get hasToken(): boolean {
    return this.token !== undefined;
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
      return new GitHubError("aborted", "The import was cancelled.");
    }
    // A CORS-blocked request looks the same as being offline, so the message does not guess.
    return new GitHubError("network", "The request to GitHub failed. Check your connection and try again.");
  }

  private async send(url: string, headers: Record<string, string>): Promise<Response> {
    if (this.signal?.aborted === true) throw new GitHubError("aborted", "The import was cancelled.");
    const f = this.fetchImpl ?? globalThis.fetch.bind(globalThis);
    let res: Response;
    try {
      res = await f(url, {
        method: "GET",
        headers,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        mode: "cors",
        ...(this.signal !== undefined ? { signal: this.signal } : {}),
      });
    } catch (e) {
      throw this.toError(e);
    }
    if (url.startsWith(API_ORIGIN)) this.noteRateLimit(res);
    if (res.ok) return res;
    throw this.statusError(res);
  }

  private noteRateLimit(res: Response): void {
    const limit = Number(res.headers.get("x-ratelimit-limit"));
    const remaining = Number(res.headers.get("x-ratelimit-remaining"));
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    if (res.headers.get("x-ratelimit-remaining") !== null && Number.isFinite(remaining) && Number.isFinite(reset)) {
      this.rateLimit = { limit: Number.isFinite(limit) ? limit : 0, remaining, resetAt: reset * 1000 };
    }
  }

  private statusError(res: Response): GitHubError {
    const s = res.status;
    if (s === 404) {
      return new GitHubError(
        "not-found",
        this.token === undefined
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
      const hint = this.token === undefined ? " Adding a token raises the limit." : "";
      return new GitHubError("rate-limited", `GitHub's request limit has been reached.${resets}${hint}`, resetAt !== undefined ? { resetAt } : {});
    }
    if (s === 403) {
      return new GitHubError("forbidden", "GitHub refused the request. You may be sending requests too fast (wait a minute and retry), or the token may lack access to this repository or need SSO authorization.");
    }
    return new GitHubError("network", `GitHub replied with an error (${s}).`);
  }
}
