import { describe, expect, it, vi } from "vitest";
import { GitHubClient } from "../../src/services/github/GitHubClient";
import { GitHubError } from "../../src/services/github/errors";
import { importRepository } from "../../src/services/github/importRepository";
import { planImport } from "../../src/services/github/planImport";
import { detectChanges, gitBlobSha, loadBaseline, pushChanges, checkBranch, branchNameProblem } from "../../src/services/github/push";
import type { FileChange } from "../../src/services/github/push";
import type { ProjectSource } from "../../src/types/project";
import type { TreeEntry } from "../../src/services/github/types";
import { makeServices } from "./helpers";

const BASE = "c".repeat(40);
const HEAD2 = "d".repeat(40);
const TOKEN = "ghp_SECRETtoken1234567890";
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

interface Req {
  method: string;
  path: string;
  body: any;
  headers: Record<string, string>;
}

/** A tiny fake of the git data API. Every call is recorded; `override` can force a reply. */
function fakeApi(opts: { heads?: Record<string, string>; tree?: TreeEntry[]; override?: (r: Req) => Response | undefined } = {}) {
  const calls: Req[] = [];
  const heads = { ...(opts.heads ?? { main: BASE }) };
  const tree = opts.tree ?? [];
  let n = 0;
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.host !== "api.github.com") throw new TypeError("unexpected host " + u.host);
    const r: Req = {
      method: init?.method ?? "GET",
      path: decodeURIComponent(u.pathname),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(r);
    const forced = opts.override?.(r);
    if (forced) return forced;
    const p = r.path.replace("/repos/octo/hello", "");
    let m: RegExpExecArray | null;
    if (r.method === "GET" && (m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) {
      const h = heads[m[1]!];
      return h ? json({ object: { sha: h } }) : json({ message: "Not Found" }, 404);
    }
    if (r.method === "GET" && /^\/git\/commits\//.test(p)) return json({ tree: { sha: "treeBase" } });
    if (r.method === "GET" && /^\/git\/trees\//.test(p)) return json({ tree, truncated: false });
    if (r.method === "GET" && p === "") return json({ default_branch: "main", private: false, size: 1 });
    if (r.method === "POST" && p === "/git/blobs") return json({ sha: `blob${++n}` }, 201);
    if (r.method === "POST" && p === "/git/trees") return json({ sha: `tree${++n}` }, 201);
    if (r.method === "POST" && p === "/git/commits") return json({ sha: `${(++n).toString(16).padStart(40, "e")}` }, 201);
    if (r.method === "PATCH" && (m = /^\/git\/refs\/heads\/(.+)$/.exec(p))) {
      heads[m[1]!] = r.body.sha;
      return json({});
    }
    if (r.method === "POST" && p === "/git/refs") {
      heads[String(r.body.ref).replace("refs/heads/", "")] = r.body.sha;
      return json({}, 201);
    }
    if (r.method === "POST" && p === "/pulls") return json({ number: 7, html_url: "https://github.com/octo/hello/pull/7" }, 201);
    return json({ message: "unhandled " + r.method + " " + p }, 500);
  });
  return { fetchFn, calls, heads };
}

const src = (over: Partial<ProjectSource> = {}): ProjectSource => ({
  kind: "github",
  owner: "octo",
  repo: "hello",
  ref: "main",
  commitSha: BASE,
  path: "",
  importedAt: 1,
  ...over,
});

const mod = (path: string, content = "x"): FileChange => ({ path, status: "modified", content, sha: "s-" + path, defaultChecked: true });
const client = (api: ReturnType<typeof fakeApi>, extra = {}) => new GitHubClient({ fetch: api.fetchFn as unknown as typeof fetch, token: TOKEN, ...extra });
const base = (extra = {}) => ({ source: src(), baseline: [] as { path: string; sha: string }[], message: "Update", target: { kind: "current" } as const, ...extra });
const writes = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.method !== "GET");

describe("gitBlobSha", () => {
  it("matches git's own object ids", async () => {
    expect(await gitBlobSha("")).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    expect(await gitBlobSha("hello\n")).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
  });
  it("counts a BOM and CRLF as bytes", async () => {
    expect(await gitBlobSha("﻿a")).not.toBe(await gitBlobSha("a"));
    expect(await gitBlobSha("a\r\n")).not.toBe(await gitBlobSha("a\n"));
  });
});

describe("detectChanges", () => {
  it("finds added, modified and deleted files, and ignores unchanged ones", async () => {
    const baseline = {
      fallback: false,
      files: [
        { path: "same.js", sha: await gitBlobSha("a") },
        { path: "edit.js", sha: await gitBlobSha("old") },
        { path: "gone.js", sha: await gitBlobSha("g") },
      ],
    };
    const out = await detectChanges(
      [
        { path: "same.js", content: "a" },
        { path: "edit.js", content: "new" },
        { path: "new.js", content: "n" },
      ],
      baseline,
    );
    expect(out.map((c) => [c.path, c.status, c.defaultChecked])).toEqual([
      ["edit.js", "modified", true],
      ["gone.js", "deleted", true],
      ["new.js", "added", true],
    ]);
  });
  it("lists deletions unticked when the baseline is the pre-push fallback", async () => {
    const out = await detectChanges([], { fallback: true, files: [{ path: "a.js", sha: "1" }] });
    expect(out).toEqual([{ path: "a.js", status: "deleted", defaultChecked: false }]);
  });
  it("records the manifest at import and uses it as the baseline", async () => {
    const { projects, files } = makeServices();
    const tree: TreeEntry[] = [
      { path: "a.js", mode: "100644", type: "blob", sha: "1".repeat(40), size: 1 },
      { path: "pic.png", mode: "100644", type: "blob", sha: "2".repeat(40), size: 1 },
    ];
    const plan = planImport(tree, { owner: "octo", repo: "hello", commitSha: BASE });
    const fetchFn = vi.fn(async () => new Response("a"));
    const res = await importRepository({ projects, files }, { plan, ref: "main", fetch: fetchFn as unknown as typeof fetch });
    expect(res.project.source?.files).toEqual([{ path: "a.js", sha: "1".repeat(40) }]);
    const next = { ...res.project.source!, commitSha: HEAD2 };
    await projects.setSource(res.project.id, next);
    expect(projects.get(res.project.id)?.source?.commitSha).toBe(HEAD2);
  });
  it("rebuilds a baseline from the tree for projects without a manifest, applying the import rules", async () => {
    const tree: TreeEntry[] = [
      { path: "app/a.js", mode: "100644", type: "blob", sha: "1".repeat(40), size: 1 },
      { path: "app/pic.png", mode: "100644", type: "blob", sha: "2".repeat(40), size: 1 },
      { path: "other/b.js", mode: "100644", type: "blob", sha: "3".repeat(40), size: 1 },
    ];
    const api = fakeApi({ tree });
    const b = await loadBaseline(client(api), src({ path: "app" }));
    expect(b).toEqual({ fallback: true, files: [{ path: "a.js", sha: "1".repeat(40) }] });
  });
});

describe("pushChanges", () => {
  it("commits to the current branch with a fast-forward, never forced", async () => {
    const api = fakeApi({ tree: [{ path: "run.sh.js", mode: "100755", type: "blob", sha: "z", size: 1 }] });
    const stages: string[] = [];
    const r = await pushChanges(client(api), {
      ...base({ baseline: [{ path: "a.js", sha: "old" }, { path: "gone.js", sha: "g" }] }),
      changes: [
        mod("run.sh.js", "edited"),
        { path: "a.js", status: "added", content: "n", sha: "sa", defaultChecked: true },
        { path: "gone.js", status: "deleted", defaultChecked: true },
      ],
      onStage: (s) => stages.push(s),
    });
    const w = writes(api);
    expect(w.map((c) => c.method + " " + c.path.replace("/repos/octo/hello", ""))).toEqual([
      "POST /git/trees",
      "POST /git/commits",
      "PATCH /git/refs/heads/main",
    ]);
    expect(w[0]!.body.base_tree).toBe("treeBase");
    expect(w[0]!.body.tree).toEqual([
      { path: "run.sh.js", mode: "100755", type: "blob", content: "edited" },
      { path: "a.js", mode: "100644", type: "blob", content: "n" },
      { path: "gone.js", mode: "100644", type: "blob", sha: null },
    ]);
    expect(w[1]!.body.parents).toEqual([BASE]);
    expect(w[2]!.body.force).toBe(false);
    expect(api.heads.main).toBe(r.commitSha);
    expect(r.source).toMatchObject({ ref: "main", commitSha: r.commitSha });
    expect(r.source.files).toEqual([{ path: "a.js", sha: "sa" }, { path: "run.sh.js", sha: "s-run.sh.js" }]);
    expect(r.commitUrl).toBe(`https://github.com/octo/hello/commit/${r.commitSha}`);
    expect(stages).toEqual(["checking", "uploading", "committing", "updating"]);
  });

  it("prefixes paths with the imported subfolder", async () => {
    const api = fakeApi();
    await pushChanges(client(api), { ...base({ source: src({ path: "packages/app" }) }), changes: [{ path: "src/n.ts", status: "added", content: "n", sha: "s", defaultChecked: true }] });
    expect(writes(api)[0]!.body.tree[0].path).toBe("packages/app/src/n.ts");
  });

  it("sends large files as blobs first", async () => {
    const api = fakeApi();
    await pushChanges(client(api), { ...base(), changes: [{ path: "big.json", status: "added", content: "x".repeat(950 * 1024), sha: "s", defaultChecked: true }] });
    const w = writes(api);
    expect(w[0]!.path).toMatch(/git\/blobs$/);
    expect(w[1]!.body.tree[0]).toMatchObject({ path: "big.json", sha: "blob1" });
    expect(w[1]!.body.tree[0].content).toBeUndefined();
  });

  it("refuses to commit on a branch that moved, and writes nothing", async () => {
    const api = fakeApi({ heads: { main: HEAD2 } });
    const e = await pushChanges(client(api), { ...base(), changes: [mod("a.js")] }).catch((x) => x);
    expect(e).toBeInstanceOf(GitHubError);
    expect(e.kind).toBe("moved");
    expect(writes(api)).toHaveLength(0);
    expect((await checkBranch(client(api), src())).state).toBe("moved");
  });

  it("treats a tag, SHA or deleted branch as needing a new branch", async () => {
    const api = fakeApi();
    const s = src({ ref: "v1.0" });
    expect((await checkBranch(client(api), s)).state).toBe("not-a-branch");
    const e = await pushChanges(client(api), { ...base({ source: s }), changes: [mod("a.js")] }).catch((x) => x);
    expect(e.kind).toBe("moved");
    expect(writes(api)).toHaveLength(0);
  });

  it("pushes to a new branch from the base commit when the branch moved, and opens a pull request", async () => {
    const api = fakeApi({ heads: { main: HEAD2 } });
    const r = await pushChanges(client(api), {
      ...base({ target: { kind: "new", name: "jspro/fix" }, openPullRequest: true, message: "Fix thing\n\nLonger body" }),
      changes: [mod("a.js")],
    });
    const w = writes(api);
    expect(w[1]!.body.parents).toEqual([BASE]);
    expect(w[2]).toMatchObject({ method: "POST", path: "/repos/octo/hello/git/refs", body: { ref: "refs/heads/jspro/fix", sha: r.commitSha } });
    expect(w[3]!.body).toEqual({ head: "jspro/fix", base: "main", title: "Fix thing", body: "Longer body" });
    expect(r.pullRequest).toEqual({ number: 7, url: "https://github.com/octo/hello/pull/7" });
    expect(r.source).toMatchObject({ ref: "jspro/fix", commitSha: r.commitSha });
    expect(api.heads.main).toBe(HEAD2); // upstream branch untouched
  });

  it("uses the default branch as the pull request base when the ref was a tag", async () => {
    const api = fakeApi();
    await pushChanges(client(api), { ...base({ source: src({ ref: "v1" }), target: { kind: "new", name: "fix" }, openPullRequest: true }), changes: [mod("a.js")] });
    expect(writes(api).at(-1)!.body.base).toBe("main");
  });

  it("keeps the commit and reports it when only the pull request fails", async () => {
    const api = fakeApi({ override: (r) => (r.path.endsWith("/pulls") ? json({ message: "x" }, 422) : undefined) });
    const r = await pushChanges(client(api), { ...base({ target: { kind: "new", name: "fix" }, openPullRequest: true }), changes: [mod("a.js")] });
    expect(r.pullRequest).toBeUndefined();
    expect(r.pullRequestError).toMatch(/pull request/);
    expect(api.heads.fix).toBe(r.commitSha);
  });

  it("reports a lost race (422 on the ref update) like a moved branch", async () => {
    const api = fakeApi({ override: (r) => (r.method === "PATCH" ? json({ message: "Update is not a fast forward" }, 422) : undefined) });
    const e = await pushChanges(client(api), { ...base(), changes: [mod("a.js")] }).catch((x) => x);
    expect(e.kind).toBe("moved");
    expect(e.message).toMatch(/new branch/);
  });

  it("reports a taken branch name", async () => {
    const api = fakeApi({ override: (r) => (r.path.endsWith("/git/refs") ? json({}, 422) : undefined) });
    const e = await pushChanges(client(api), { ...base({ target: { kind: "new", name: "dup" } }), changes: [mod("a.js")] }).catch((x) => x);
    expect(e.kind).toBe("conflict");
    expect(e.message).toContain('"dup"');
  });

  it("can be cancelled before the branch moves, and not after", async () => {
    const ac = new AbortController();
    const api = fakeApi({ override: (r) => { if (r.path.endsWith("/git/commits") && r.method === "POST") ac.abort(); return undefined; } });
    const c = new GitHubClient({ fetch: api.fetchFn as unknown as typeof fetch, token: TOKEN, signal: ac.signal, cancelledMessage: "The push was cancelled." });
    const e = await pushChanges(c, { ...base(), changes: [mod("a.js")], signal: ac.signal }).catch((x) => x);
    expect(e.kind).toBe("aborted");
    expect(e.message).toBe("The push was cancelled.");
    expect(writes(api).some((w) => w.method === "PATCH")).toBe(false);
    expect(api.heads.main).toBe(BASE);
  });

  it("a cancel that arrives during the ref update does not hide that the branch moved", async () => {
    const ac = new AbortController();
    const api = fakeApi({ override: (r) => { if (r.method === "PATCH") ac.abort(); return undefined; } });
    const c = new GitHubClient({ fetch: api.fetchFn as unknown as typeof fetch, token: TOKEN, signal: ac.signal, cancelledMessage: "The push was cancelled." });
    const r = await pushChanges(c, { ...base(), changes: [mod("a.js")], signal: ac.signal });
    expect(api.heads.main).toBe(r.commitSha);
    expect(r.source.commitSha).toBe(r.commitSha);
    const patch = api.fetchFn.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(patch[1]!.signal).toBeUndefined();
  });

  it("keeps the success when looking up the pull request base fails", async () => {
    const api = fakeApi({
      heads: {},
      override: (r) => (r.method === "GET" && r.path === "/repos/octo/hello" ? json({}, 500) : undefined),
    });
    const r = await pushChanges(client(api), { ...base({ source: src({ ref: "v1.0" }), target: { kind: "new", name: "fix" }, openPullRequest: true }), changes: [mod("a.js")] });
    expect(api.heads.fix).toBe(r.commitSha);
    expect(r.pullRequest).toBeUndefined();
    expect(r.pullRequestError).toBeDefined();
  });

  it.each([
    [403, "forbidden", /cannot write to octo\/hello.*Contents.*repo scope/s],
    [404, "forbidden", /cannot write to octo\/hello/],
    [401, "unauthorized", /did not accept that token/],
    [409, "empty", /repository is empty/],
  ])("maps a %i on a write to plain words", async (status, kind, msg) => {
    const api = fakeApi({ override: (r) => (r.path.endsWith("/git/trees") && r.method === "POST" ? json({ message: "m" }, status) : undefined) });
    const e = await pushChanges(client(api), { ...base(), changes: [mod("a.js")] }).catch((x) => x);
    expect(e.kind).toBe(kind);
    expect(e.message).toMatch(msg);
    expect(e.message).not.toContain(TOKEN);
  });

  it("reports a rate limit with its reset time", async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const api = fakeApi({ override: (r) => (r.method === "POST" ? json({}, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset }) : undefined) });
    const e = await pushChanges(client(api), { ...base(), changes: [mod("a.js")] }).catch((x) => x);
    expect(e.kind).toBe("rate-limited");
    expect(e.resetAt).toBe(Number(reset) * 1000);
  });

  it("validates input before any request", async () => {
    const api = fakeApi();
    const run = (over: object, changes = [mod("a.js")]) => pushChanges(client(api), { ...base(over), changes }).then(
        () => { throw new Error("expected a refusal"); },
        (x: unknown) => x as GitHubError,
      );
    expect((await run({ message: "  " })).message).toMatch(/commit message/);
    expect((await run({}, [])).message).toMatch(/no changes/);
    expect((await run({ openPullRequest: true })).message).toMatch(/new branch/);
    expect((await run({ target: { kind: "new", name: "bad name" } })).kind).toBe("invalid");
    const many = Array.from({ length: 301 }, (_, i) => mod(`f${i}.js`));
    expect((await run({}, many)).kind).toBe("too-large");
    expect(api.calls).toHaveLength(0);
  });

  it("branchNameProblem accepts normal names and rejects git-invalid ones", () => {
    for (const ok of ["fix", "jspro/fix-1", "a.b"]) expect(branchNameProblem(ok)).toBeNull();
    for (const bad of ["", "a b", "a..b", "-x", "x.", "a/.b", "x.lock", "a//b", "a@{b", "a:b"]) expect(branchNameProblem(bad)).not.toBeNull();
  });
});

describe("authenticated fetch", () => {
  it("adds no Authorization header itself and still counts as having a token", async () => {
    const api = fakeApi();
    const c = new GitHubClient({ fetch: api.fetchFn as unknown as typeof fetch, authenticated: true });
    expect(c.hasToken).toBe(true);
    await pushChanges(c, { ...base(), changes: [mod("a.js")] });
    expect(api.calls.every((r) => r.headers.Authorization === undefined)).toBe(true);
  });
  it("sends a token only to api.github.com with credentials omitted", async () => {
    const api = fakeApi();
    await pushChanges(client(api), { ...base(), changes: [mod("a.js")] });
    expect(api.calls.every((r) => r.headers.Authorization === `Bearer ${TOKEN}`)).toBe(true);
    for (const [, init] of api.fetchFn.mock.calls) {
      expect(init?.credentials).toBe("omit");
      expect(init?.referrerPolicy).toBe("no-referrer");
    }
  });
});
