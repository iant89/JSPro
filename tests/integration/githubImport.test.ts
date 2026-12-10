import { afterEach, describe, expect, it, vi } from "vitest";
import { fileBytes } from "../../src/services/export/ProjectExporter";
import { GitHubClient } from "../../src/services/github/GitHubClient";
import { GitHubError } from "../../src/services/github/errors";
import { downloadPlan } from "../../src/services/github/download";
import { importRepository, uniqueProjectName } from "../../src/services/github/importRepository";
import { parseRepoInput } from "../../src/services/github/parseRepoInput";
import { planImport, MAX_FILES } from "../../src/services/github/planImport";
import { resolveTarget } from "../../src/services/github/resolveTarget";
import type { TreeEntry } from "../../src/services/github/types";
import { makeServices } from "./helpers";

const SHA = "a".repeat(40);
const TOKEN = "ghp_SECRETtoken1234567890";
const enc = (s: string) => new TextEncoder().encode(s);
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const arr = (b: ArrayLike<number>) => Array.from(b);

interface Repo {
  files: Record<string, Uint8Array>;
  tree?: TreeEntry[];
  extraTree?: Partial<TreeEntry>[];
  refs?: Record<string, string>;
  truncated?: boolean;
  isPrivate?: boolean;
}

interface Call {
  url: string;
  init: RequestInit;
}

/** A fake GitHub: api.github.com and raw.githubusercontent.com over a stubbed fetch. No live network. */
function fakeGitHub(repo: Repo, opts: { failStatus?: (url: string) => Response | undefined; delay?: boolean } = {}) {
  const calls: Call[] = [];
  const paths = Object.keys(repo.files);
  const blobShaOf = (p: string) => `b${paths.indexOf(p).toString(16).padStart(39, "0")}`;
  const tree: TreeEntry[] =
    repo.tree ??
    paths.map((p) => ({ path: p, mode: "100644", type: "blob" as const, sha: blobShaOf(p), size: repo.files[p]!.length }));
  const refs = repo.refs ?? { main: SHA };
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const forced = opts.failStatus?.(url);
    if (forced) return forced;
    if (opts.delay) await new Promise((r) => setTimeout(r, 5));
    if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
    const u = new URL(url);
    if (u.host === "raw.githubusercontent.com") {
      const m = /^\/octo\/hello\/([^/]+)\/(.+)$/.exec(u.pathname);
      const f = m && m[1] === SHA ? repo.files[decodeURIComponent(m[2]!)] : undefined;
      return f ? new Response(f.slice().buffer) : new Response("404", { status: 404 });
    }
    if (u.host !== "api.github.com") throw new TypeError("unexpected host " + u.host);
    const p = decodeURIComponent(u.pathname);
    if (p === "/repos/octo/hello") return json({ default_branch: "main", private: repo.isPrivate ?? false, size: 10 });
    let m = /^\/repos\/octo\/hello\/commits\/(.+)$/.exec(p);
    if (m) {
      const sha = refs[m[1]!];
      return sha ? new Response(sha) : json({ message: "No commit found" }, 422);
    }
    if (p === `/repos/octo/hello/git/trees/${SHA}`) return json({ sha: SHA, tree: [...tree, ...((repo.extraTree ?? []) as TreeEntry[])], truncated: repo.truncated ?? false });
    m = /^\/repos\/octo\/hello\/git\/blobs\/(.+)$/.exec(p);
    if (m) {
      const path = paths.find((q) => blobShaOf(q) === m![1]);
      return path ? json({ content: b64(repo.files[path]!), encoding: "base64" }) : json({}, 404);
    }
    if (p === "/repos/octo/hello/branches") return json([{ name: "main" }, { name: "dev" }]);
    return json({ message: "nope" }, 404);
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}

const ctx = { owner: "octo", repo: "hello", commitSha: SHA };
const BOM_CRLF = new Uint8Array([0xef, 0xbb, 0xbf, ...enc("export const a = 1;\r\nexport const b = 2;\r\n")]);

afterEach(() => vi.restoreAllMocks());

describe("planImport", () => {
  const blob = (path: string, size = 10, extra: Partial<TreeEntry> = {}): TreeEntry => ({ path, mode: "100644", type: "blob", sha: "x", size, ...extra });

  it("keeps supported files, re-roots at a subfolder and reports every skip with a reason", () => {
    const tree: TreeEntry[] = [
      { path: "src", mode: "040000", type: "tree", sha: "t" },
      blob("src/a.ts"),
      blob("src/Logo.PNG"),
      blob("src/big.js", 2 * 1024 * 1024),
      blob("src/link.js", 3, { mode: "120000" }),
      { path: "src/vendor", mode: "160000", type: "commit", sha: "c" },
      blob("src/A.TS"),
      blob("src/con trol\u0001.js"),
      blob("src/b.json"),
      blob("README.md"),
    ];
    const plan = planImport(tree, ctx, { subdir: "/src/" });
    expect(plan.entries.map((e) => e.path)).toEqual(["a.ts", "b.json"]);
    expect(plan.entries[0]!.sourcePath).toBe("src/a.ts");
    const reasons = Object.fromEntries(plan.skipped.map((s) => [s.name, s.reason]));
    expect(reasons["Logo.PNG"]).toMatch(/unsupported file type/);
    expect(reasons["big.js"]).toMatch(/1 MB/);
    expect(reasons["link.js"]).toMatch(/symbolic link/);
    expect(reasons["vendor"]).toMatch(/submodule/);
    expect(reasons["A.TS"]).toMatch(/clashes/);
    expect(reasons["con trol\u0001.js"]).toBeDefined();
    expect(reasons["README.md"]).toBeUndefined(); // outside the subfolder, not part of this import
    expect(plan.totals).toEqual({ files: 2, bytes: 20 });
    expect(plan.subdir).toBe("src");
  });

  it("skips (never throws on) dotfiles, deep clashes and file/folder name clashes", () => {
    const plan = planImport([blob(".gitignore"), blob("a.js"), blob("a.js/b.js"), blob("d/E.js"), blob("D/f.js")], ctx);
    // d/ and D/ are the same folder, so both files import into it; a file cannot share a name with a folder.
    expect(plan.entries.map((e) => e.path)).toEqual(["a.js", "d/E.js", "D/f.js"]);
    expect(plan.skipped.map((s) => s.name).sort()).toEqual([".gitignore", "a.js/b.js"]);
  });

  it("refuses too many files and too many bytes before any download", () => {
    const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => blob(`f${i}.js`));
    expect(() => planImport(many, ctx)).toThrow(expect.objectContaining({ kind: "too-large" }));
    const heavy = Array.from({ length: 21 }, (_, i) => blob(`h${i}.js`, 1024 * 1024));
    let err: GitHubError | undefined;
    try {
      planImport(heavy, ctx);
    } catch (e) {
      err = e as GitHubError;
    }
    expect(err?.kind).toBe("too-large");
    expect(err?.message).toMatch(/subfolder/);
  });
});

describe("GitHubClient hygiene and errors", () => {
  it("sends credentials omit, no-referrer, the API version, and the token only to api.github.com", async () => {
    const gh = fakeGitHub({ files: { "a.js": enc("1") } });
    const client = new GitHubClient({ token: TOKEN, fetch: gh.fetchFn });
    await client.getRepo("octo", "hello");
    const plan = planImport(await client.loadTree("octo", "hello", SHA), ctx);
    await downloadPlan(plan, { token: TOKEN, fetch: gh.fetchFn });
    for (const c of gh.calls) {
      expect(c.init.credentials).toBe("omit");
      expect(c.init.referrerPolicy).toBe("no-referrer");
      expect(new URL(c.url).host).toBe("api.github.com");
      expect((c.init.headers as Record<string, string>)["X-GitHub-Api-Version"]).toBe("2022-11-28");
      expect((c.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
      expect(c.url).not.toContain(TOKEN);
    }
  });

  it("public downloads go to raw.githubusercontent.com pinned to the commit, with no Authorization header", async () => {
    const gh = fakeGitHub({ files: { "src/a b.js": enc("1") } });
    const plan = planImport(await new GitHubClient({ fetch: gh.fetchFn }).loadTree("octo", "hello", SHA), ctx);
    await downloadPlan(plan, { fetch: gh.fetchFn });
    const raw = gh.calls.filter((c) => c.url.includes("raw.githubusercontent.com"));
    expect(raw.map((c) => c.url)).toEqual([`https://raw.githubusercontent.com/octo/hello/${SHA}/src/a%20b.js`]);
    expect(gh.calls.some((c) => (c.init.headers as Record<string, string>).Authorization !== undefined)).toBe(false);
  });

  const statusCases: [string, Response, string][] = [
    ["404", new Response("", { status: 404 }), "not-found"],
    ["401", new Response("", { status: 401 }), "unauthorized"],
    ["403 other", new Response("", { status: 403 }), "forbidden"],
    ["403 limit", new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000" } }), "rate-limited"],
  ];
  it.each(statusCases)("maps %s to a typed error without leaking the token", async (_n, response, kind) => {
    const client = new GitHubClient({ token: TOKEN, fetch: (async () => response.clone()) as unknown as typeof fetch });
    const err = await client.getRepo("octo", "hello").catch((e: unknown) => e as GitHubError);
    expect(err).toBeInstanceOf(GitHubError);
    expect((err as GitHubError).kind).toBe(kind);
    expect(JSON.stringify([(err as Error).message, (err as Error).stack ?? "", (err as Error).name])).not.toContain(TOKEN);
  });

  it("rate-limit errors carry the reset time and say it in words", async () => {
    const res = new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000" } });
    const err = (await new GitHubClient({ fetch: (async () => res.clone()) as unknown as typeof fetch }).getRepo("o", "r").catch((e: unknown) => e)) as GitHubError;
    expect(err.kind).toBe("rate-limited");
    expect(err.resetAt).toBe(1893456000_000);
    expect(err.message).toMatch(/request limit has been reached\. It resets at .+\. Adding a token raises the limit\.$/);
    const withToken = (await new GitHubClient({ token: TOKEN, fetch: (async () => res.clone()) as unknown as typeof fetch }).getRepo("o", "r").catch((e: unknown) => e)) as GitHubError;
    expect(withToken.message).not.toMatch(/Adding a token/);
  });

  it("not-found says to add a token only when none was given", async () => {
    const f = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const a = (await new GitHubClient({ fetch: f }).getRepo("o", "r").catch((e: unknown) => e)) as GitHubError;
    const b = (await new GitHubClient({ token: TOKEN, fetch: f }).getRepo("o", "r").catch((e: unknown) => e)) as GitHubError;
    expect(a.message).toMatch(/add a token/);
    expect(b.message).not.toMatch(/add a token/);
  });

  it("network failure and abort are distinct kinds", async () => {
    const down = (async () => { throw new TypeError("Failed to fetch https://api.github.com/?t=" + TOKEN); }) as unknown as typeof fetch;
    const e1 = (await new GitHubClient({ token: TOKEN, fetch: down }).getRepo("o", "r").catch((e: unknown) => e)) as GitHubError;
    expect(e1.kind).toBe("network");
    expect(e1.message).not.toContain(TOKEN);
    const ac = new AbortController();
    ac.abort();
    const e2 = (await new GitHubClient({ signal: ac.signal, fetch: down }).getRepo("o", "r").catch((e: unknown) => e)) as GitHubError;
    expect(e2.kind).toBe("aborted");
  });

  it("refuses a truncated tree and reads rate-limit headers", async () => {
    const gh = fakeGitHub({ files: { "a.js": enc("1") }, truncated: true });
    const client = new GitHubClient({ fetch: gh.fetchFn });
    await expect(client.loadTree("octo", "hello", SHA)).rejects.toMatchObject({ kind: "truncated" });
    const res = new Response("{}", { headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "57", "x-ratelimit-reset": "1893456000" } });
    const c2 = new GitHubClient({ fetch: (async () => res) as unknown as typeof fetch });
    await c2.getRepo("o", "r").catch(() => undefined);
    expect(c2.rateLimit).toEqual({ limit: 60, remaining: 57, resetAt: 1893456000_000 });
  });
});

describe("resolveTarget", () => {
  it("uses the default branch, a branch with a slash (longest first) and reports missing refs", async () => {
    const gh = fakeGitHub({ files: {}, refs: { main: SHA, "feat/x": SHA } });
    const client = new GitHubClient({ fetch: gh.fetchFn });
    expect(await resolveTarget(client, parseRepoInput("octo/hello")!)).toMatchObject({ ref: "main", commitSha: SHA, subdir: "" });
    expect(await resolveTarget(client, parseRepoInput("https://github.com/octo/hello/tree/feat/x/src/lib")!)).toMatchObject({ ref: "feat/x", subdir: "src/lib" });
    await expect(resolveTarget(client, parseRepoInput("https://github.com/octo/hello/tree/nope/a")!)).rejects.toMatchObject({ kind: "not-found" });
  });
});

describe("importRepository", () => {
  const repoFiles = {
    "index.ts": enc("console.log(1)\n"),
    "src/main.ts": BOM_CRLF,
    "src/util/mod.js": enc("export {}\n"),
    "bin.js": new Uint8Array([0x61, 0xff, 0xfe]),
    "big.json": enc("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 9\n"),
  };

  async function plan(gh: ReturnType<typeof fakeGitHub>, subdir = "") {
    const tree = await new GitHubClient({ fetch: gh.fetchFn }).loadTree("octo", "hello", SHA);
    return planImport(tree, ctx, { subdir });
  }

  it("creates a project with byte-exact files, source, entry file and a reported skip list (public path)", async () => {
    const gh = fakeGitHub({ files: repoFiles });
    const { projects, files } = makeServices();
    const progress: number[] = [];
    const result = await importRepository({ projects, files }, { plan: await plan(gh), ref: "main", fetch: gh.fetchFn, onProgress: (d) => progress.push(d), now: () => 42 });
    expect(result.project.name).toBe("hello");
    expect(result.project.source).toEqual({ kind: "github", owner: "octo", repo: "hello", ref: "main", commitSha: SHA, path: "", importedAt: 42, files: [
      { path: "index.ts", sha: "b" + "0".repeat(39) },
      { path: "src/main.ts", sha: "b" + "0".repeat(38) + "1" },
      { path: "src/util/mod.js", sha: "b" + "0".repeat(38) + "2" },
    ] });
    expect(result.importedCount).toBe(3);
    expect(result.entryPath).toBe("index.ts");
    await projects.open(result.project.id);
    expect(projects.get(result.project.id)?.entryFileId).toBe(files.findByPath(result.project.id, "index.ts")?.id);
    const node = files.findByPath(result.project.id, "src/main.ts");
    expect(node?.kind === "file" && arr(fileBytes(node.content))).toEqual(arr(BOM_CRLF));
    expect(result.skipped.map((s) => s.name).sort()).toEqual(["big.json", "bin.js"]);
    expect(result.skipped.find((s) => s.name === "bin.js")!.reason).toMatch(/UTF-8/);
    expect(result.skipped.find((s) => s.name === "big.json")!.reason).toMatch(/LFS/);
    expect(progress.at(-1)).toBe(5);
  });

  it("token path uses the blobs API and stays byte-exact (BOM + CRLF)", async () => {
    const gh = fakeGitHub({ files: repoFiles, isPrivate: true });
    const { projects, files } = makeServices();
    const result = await importRepository({ projects, files }, { plan: await plan(gh), ref: "main", token: TOKEN, fetch: gh.fetchFn });
    await projects.open(result.project.id);
    const node = files.findByPath(result.project.id, "src/main.ts");
    expect(node?.kind === "file" && arr(fileBytes(node.content))).toEqual(arr(BOM_CRLF));
    expect(gh.calls.filter((c) => c.url.includes("/git/blobs/")).length).toBe(5);
    expect(gh.calls.some((c) => c.url.includes("raw.githubusercontent.com"))).toBe(false);
    for (const c of gh.calls) expect(c.url).not.toContain(TOKEN);
  });

  it("imports a subfolder re-rooted and picks src/main entry candidates in order", async () => {
    const gh = fakeGitHub({ files: { "pkg/src/main.ts": enc("1"), "pkg/index.js": enc("2"), "other.js": enc("3") } });
    const { projects, files } = makeServices();
    const result = await importRepository({ projects, files }, { plan: await plan(gh, "pkg"), ref: "main", fetch: gh.fetchFn });
    expect(result.entryPath).toBe("src/main.ts"); // ts candidates before js
    expect(result.project.source?.path).toBe("pkg");
    await projects.open(result.project.id);
    expect(files.findByPath(result.project.id, "other.js")).toBeUndefined();
    expect(files.findByPath(result.project.id, "index.js")).toBeDefined();
  });

  it("makes the project name unique and leaves existing projects alone", async () => {
    const gh = fakeGitHub({ files: { "a.js": enc("1") } });
    const { projects, files } = makeServices();
    await projects.create("hello");
    const r = await importRepository({ projects, files }, { plan: await plan(gh), ref: "main", fetch: gh.fetchFn });
    expect(r.project.name).toBe("hello (2)");
    expect(projects.list()).toHaveLength(2);
    expect(uniqueProjectName("X", ["x", "x (2)"])).toBe("X (3)");
  });

  it("deletes nothing and creates nothing when the repository has no importable files", async () => {
    const gh = fakeGitHub({ files: { "bin.js": new Uint8Array([0xff, 0xfe]) } });
    const { projects, files } = makeServices();
    await expect(importRepository({ projects, files }, { plan: await plan(gh), ref: "main", fetch: gh.fetchFn })).rejects.toMatchObject({ kind: "empty" });
    expect(projects.list()).toHaveLength(0);
  });

  it("leaves no project when a download fails (404, 403 rate limit, 401)", async () => {
    for (const [status, kind] of [[404, "not-found"], [403, "rate-limited"], [401, "unauthorized"]] as const) {
      const gh = fakeGitHub({ files: repoFiles }, {
        failStatus: (url) =>
          url.includes("raw.githubusercontent.com/octo/hello") && url.endsWith("main.ts")
            ? new Response("", { status, headers: status === 403 ? { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000" } : {} })
            : undefined,
      });
      const { projects, files } = makeServices();
      const p = await plan(gh);
      await expect(importRepository({ projects, files }, { plan: p, ref: "main", fetch: gh.fetchFn })).rejects.toMatchObject({ kind });
      expect(projects.list()).toHaveLength(0);
    }
  });

  it("cancelling mid-download aborts requests and leaves no project", async () => {
    const gh = fakeGitHub({ files: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${i}.js`, enc(String(i))])) }, { delay: true });
    const { projects, files } = makeServices();
    const p = await plan(gh);
    const ac = new AbortController();
    const run = importRepository({ projects, files }, { plan: p, ref: "main", fetch: gh.fetchFn, signal: ac.signal, onProgress: (d) => { if (d === 3) ac.abort(); } });
    await expect(run).rejects.toMatchObject({ kind: "aborted" });
    expect(projects.list()).toHaveLength(0);
    expect(gh.calls.filter((c) => c.url.includes("raw.")).length).toBeLessThan(30);
  });

  it("removes the half-made project when file creation fails", async () => {
    const gh = fakeGitHub({ files: { "a.js": enc("1") } });
    const { projects, files } = makeServices();
    vi.spyOn(files, "createFromPaths").mockRejectedValue(new Error("disk full"));
    await expect(importRepository({ projects, files }, { plan: await plan(gh), ref: "main", fetch: gh.fetchFn })).rejects.toThrow("disk full");
    expect(projects.list()).toHaveLength(0);
  });

  it("never lets a token reach errors, console, storage or the persisted project", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const gh = fakeGitHub({ files: repoFiles }, { failStatus: (u) => (u.includes("/git/blobs/") && u.includes("b000000000000000000000000000000000000002") ? new Response("", { status: 401 }) : undefined) });
    const { projects, files, db } = makeServices();
    const p = await plan(gh);
    const failure = await importRepository({ projects, files }, { plan: p, ref: "main", token: TOKEN, fetch: gh.fetchFn }).catch((e: unknown) => e as Error);
    expect(failure).toMatchObject({ kind: "unauthorized" });
    const ok = fakeGitHub({ files: repoFiles });
    const done = await importRepository({ projects, files }, { plan: p, ref: "main", token: TOKEN, fetch: ok.fetchFn });
    const everything = JSON.stringify([
      (failure as Error).message, (failure as Error).stack, done, await db.listProjects(), await db.listFiles(done.project.id),
      log.mock.calls, warn.mock.calls, err.mock.calls, [...gh.calls, ...ok.calls].map((c) => c.url),
      Object.entries(localStorage),
    ]);
    expect(everything).not.toContain(TOKEN);
  });
});
