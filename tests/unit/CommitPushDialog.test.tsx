import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommitPushMount } from "../../src/components/Git/CommitPushMount";
import { importRepository } from "../../src/services/github/importRepository";
import { planImport } from "../../src/services/github/planImport";
import { gitBlobSha } from "../../src/services/github/push";
import type { TreeEntry } from "../../src/services/github/types";
import type { VaultClient } from "../../src/services/vault/VaultClient";
import { VaultError } from "../../src/services/vault/VaultClient";
import type { VaultSnapshot } from "../../src/types/vault";
import { createServices } from "./testUtils";
import { render } from "@testing-library/react";
import { AppServicesProvider } from "../../src/app/StoreContext";

const BASE = "c".repeat(40);
const TOKEN = "ghp_SECRETtoken1234567890";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Req {
  method: string;
  path: string;
  body: any;
  auth: string | undefined;
}

function fakeGitHub(opts: { head?: string; status?: number } = {}) {
  const calls: Req[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const headers = new Headers(init?.headers);
    const r: Req = { method: init?.method ?? "GET", path: decodeURIComponent(u.pathname), body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: headers.get("authorization") ?? undefined };
    calls.push(r);
    if (opts.status !== undefined && r.method === "GET" && r.path.includes("/git/ref/")) return json({ message: "Bad credentials" }, opts.status);
    const p = r.path.replace("/repos/octo/hello", "");
    if (r.method === "GET" && p === "/git/ref/heads/main") return json({ object: { sha: opts.head ?? BASE } });
    if (r.method === "GET" && p.startsWith("/git/commits/")) return json({ tree: { sha: "treeBase" } });
    if (r.method === "GET" && p.startsWith("/git/trees/")) {
      return json({ truncated: false, tree: [{ path: "a.js", mode: "100644", type: "blob", sha: "1".repeat(40), size: 1 }] });
    }
    if (r.method === "GET" && p === "") return json({ default_branch: "main", private: false, size: 1 });
    if (r.method === "POST" && p === "/git/trees") return json({ sha: "treeNew" }, 201);
    if (r.method === "POST" && p === "/git/commits") return json({ sha: "e".repeat(40) }, 201);
    if (r.method === "PATCH" && p === "/git/refs/heads/main") return json({});
    if (r.method === "POST" && p === "/git/refs") return json({}, 201);
    if (r.method === "POST" && p === "/pulls") return json({ number: 7, html_url: "https://github.com/octo/hello/pull/7" }, 201);
    return json({ message: "unhandled " + r.method + " " + p }, 500);
  });
  return { fn, calls };
}

function fakeVault(initial: VaultSnapshot, fetchFn: typeof fetch) {
  let snap = initial;
  const listeners = new Set<() => void>();
  const unlock = vi.fn(async (password: string) => {
    if (password !== "correct horse battery") throw new VaultError("wrong-password", "Wrong password.", 4);
    snap = { ...snap, status: "unlocked", attemptsLeft: null };
    listeners.forEach((l) => l());
    return snap;
  });
  const fetchFor = vi.fn(() => fetchFn);
  const client = { subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)), getSnapshot: () => snap, unlock, fetchFor } as unknown as VaultClient;
  return { client, unlock, fetchFor };
}

async function setup(opts: { vault?: ReturnType<typeof fakeVault>; github?: boolean } = {}) {
  const services = createServices();
  const { workspace, commands } = services;
  await act(async () => void (await workspace.start()));
  if (opts.github !== false) {
    const content = { "a.js": "edited a\n", "b.js": "new b\n" };
    const tree: TreeEntry[] = [
      { path: "a.js", mode: "100644", type: "blob", sha: await gitBlobSha("original a\n"), size: 1 },
      { path: "gone.js", mode: "100644", type: "blob", sha: await gitBlobSha("gone\n"), size: 1 },
    ];
    const plan = planImport(tree, { owner: "octo", repo: "hello", commitSha: BASE });
    const res = await importRepository(workspace, {
      plan,
      ref: "main",
      fetch: (async (url: string) => new Response(String(url).endsWith("a.js") ? "original a\n" : "gone\n")) as unknown as typeof fetch,
    });
    await act(async () => void (await workspace.projects.open(res.project.id)));
    const a = workspace.files.nodesOf(res.project.id).find((n) => n.kind === "file" && n.name === "a.js")!;
    workspace.files.update(a.id, content["a.js"]);
    await workspace.files.createFile(res.project.id, null, "b.js", content["b.js"]);
    workspace.confirmations.setHandler(async () => true);
    const gone = workspace.files.nodesOf(res.project.id).find((n) => n.name === "gone.js")!;
    await workspace.files.delete(gone.id);
  }
  const value = { ...services, ...(opts.vault !== undefined ? { vault: opts.vault.client } : {}) };
  render(
    <AppServicesProvider value={value}>
      <CommitPushMount />
    </AppServicesProvider>,
  );
  return { ...services, open: () => act(async () => void (await commands.execute("git.commitPush"))) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("git.commitPush command", () => {
  it("is disabled for projects that did not come from GitHub", async () => {
    const { commands } = await setup({ github: false });
    expect(commands.isEnabled("git.commitPush")).toBe(false);
  });
  it("is disabled while offline and enabled for GitHub projects", async () => {
    const { commands } = await setup();
    expect(commands.isEnabled("git.commitPush")).toBe(true);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(commands.isEnabled("git.commitPush")).toBe(false);
  });
});

describe("Commit & Push dialog", () => {
  it("lists changed files, pushes to the current branch with a one-time token and records the new commit", async () => {
    const user = userEvent.setup();
    const gh = fakeGitHub();
    vi.stubGlobal("fetch", gh.fn);
    const { open, workspace } = await setup();
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Commit & Push" });
    const list = await within(dialog).findByTestId("push-files");
    expect(within(list).getByRole("button", { name: "a.js" })).toBeInTheDocument();
    expect(within(list).getByLabelText("Modified")).toBeInTheDocument();
    expect(within(list).getByLabelText("Added")).toBeInTheDocument();
    expect(within(list).getByLabelText("Deleted")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /^Commit & Push/ })).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Paste token"), TOKEN);
    await user.click(within(dialog).getByRole("button", { name: "Check GitHub" }));
    await within(dialog).findByText(/Commit to main/);
    await user.type(within(dialog).getByLabelText("Commit message"), "Edit things");
    await user.click(within(dialog).getByRole("button", { name: /^Commit & Push/ }));

    const result = await within(dialog).findByTestId("push-result");
    expect(within(result).getByRole("link", { name: /View the commit/ })).toHaveAttribute("href", `https://github.com/octo/hello/commit/${"e".repeat(40)}`);
    const tree = gh.calls.find((c) => c.path.endsWith("/git/trees") && c.method === "POST")!;
    expect(tree.body.tree.map((e: any) => [e.path, e.sha === null ? "delete" : "put"]).sort()).toEqual([["a.js", "put"], ["b.js", "put"], ["gone.js", "delete"]]);
    expect(gh.calls.find((c) => c.method === "PATCH")?.body).toMatchObject({ sha: "e".repeat(40), force: false });
    const project = workspace.projects.get(workspace.projects.activeProjectId!)!;
    expect(project.source?.commitSha).toBe("e".repeat(40));
    expect(project.source?.files?.map((f) => f.path).sort()).toEqual(["a.js", "b.js"]);
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it("says so when the push worked but the project could not record the new commit", async () => {
    const user = userEvent.setup();
    const gh = fakeGitHub();
    vi.stubGlobal("fetch", gh.fn);
    const { open, workspace, store } = await setup();
    vi.spyOn(workspace.projects, "setSource").mockRejectedValue(new Error("disk full"));
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Commit & Push" });
    await within(dialog).findByTestId("push-files");
    await user.type(within(dialog).getByLabelText("Paste token"), TOKEN);
    await user.click(within(dialog).getByRole("button", { name: "Check GitHub" }));
    await within(dialog).findByText(/Commit to main/);
    await user.type(within(dialog).getByLabelText("Commit message"), "Edit things");
    await user.click(within(dialog).getByRole("button", { name: /^Commit & Push/ }));

    const result = await within(dialog).findByTestId("push-result");
    expect(within(result).getByRole("link", { name: /View the commit/ })).toBeInTheDocument();
    expect(within(result).getByRole("alert")).toHaveTextContent("could not record the new commit");
    expect(within(result).queryByText(/now points at the new commit/)).toBeNull();
    expect(store.getState().notifications.items.some((n) => n.message.includes("could not record it"))).toBe(true);
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it("forces a new branch when the branch moved, and opens a pull request", async () => {
    const user = userEvent.setup();
    const gh = fakeGitHub({ head: "f".repeat(40) });
    vi.stubGlobal("fetch", gh.fn);
    const { open } = await setup();
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Commit & Push" });
    await user.type(await within(dialog).findByLabelText("Paste token"), TOKEN);
    await user.click(within(dialog).getByRole("button", { name: "Check GitHub" }));
    await within(dialog).findByText(/will not commit on top of it/);
    expect(within(dialog).getByRole("radio", { name: /Commit to main/ })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Commit message"), "Edit things\n\nBody text");
    await user.click(within(dialog).getByRole("checkbox", { name: "Open a pull request" }));
    const name = within(dialog).getByLabelText("New branch name");
    await user.clear(name);
    await user.type(name, "bad name");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(/not a valid branch name/);
    expect(within(dialog).getByRole("button", { name: /^Commit & Push/ })).toBeDisabled();
    await user.clear(name);
    await user.type(name, "jspro/edits");
    await user.click(within(dialog).getByRole("button", { name: /^Commit & Push/ }));
    await within(dialog).findByTestId("push-result");
    expect(within(dialog).getByRole("link", { name: "View pull request #7" })).toBeInTheDocument();
    expect(gh.calls.find((c) => c.method === "POST" && c.path.endsWith("/git/refs"))?.body.ref).toBe("refs/heads/jspro/edits");
    expect(gh.calls.find((c) => c.path.endsWith("/pulls"))?.body).toMatchObject({ head: "jspro/edits", base: "main", title: "Edit things", body: "Body text" });
    expect(gh.calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("explains a rejected token in plain words and pushes nothing", async () => {
    const user = userEvent.setup();
    const gh = fakeGitHub({ status: 401 });
    vi.stubGlobal("fetch", gh.fn);
    const { open } = await setup();
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Commit & Push" });
    await user.type(await within(dialog).findByLabelText("Paste token"), TOKEN);
    await user.click(within(dialog).getByRole("button", { name: "Check GitHub" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/token/i);
    expect(gh.calls.some((c) => c.method !== "GET")).toBe(false);
    expect(within(dialog).getByRole("alert")).not.toHaveTextContent(TOKEN);
  });

  it("unlocks the vault inline and sends requests through the vault's fetch without a token in the page", async () => {
    const user = userEvent.setup();
    const gh = fakeGitHub();
    const vault = fakeVault(
      { status: "locked", attemptsLeft: null, items: [] },
      gh.fn as unknown as typeof fetch,
    );
    // After unlocking the snapshot lists the saved token.
    const snapshotWithItem: VaultSnapshot = {
      status: "unlocked",
      attemptsLeft: null,
      items: [{ id: "i1", label: "Work token", kind: "github-token", allowedOrigin: "https://api.github.com", createdAt: 1, lastUsedAt: null }],
    };
    const real = vault.client as unknown as { getSnapshot: () => VaultSnapshot; subscribe: (l: () => void) => () => void };
    let unlocked = false;
    const listeners = new Set<() => void>();
    real.subscribe = (l) => (listeners.add(l), () => listeners.delete(l));
    const lockedSnapshot: VaultSnapshot = { status: "locked", attemptsLeft: null, items: [] };
    real.getSnapshot = () => (unlocked ? snapshotWithItem : lockedSnapshot);
    vault.unlock.mockImplementation(async (pw: string) => {
      if (pw !== "correct horse battery") throw new VaultError("wrong-password", "Wrong password.", 4);
      unlocked = true;
      listeners.forEach((l) => l());
      return snapshotWithItem;
    });

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("must use the vault fetch"))));
    const { open } = await setup({ vault });
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Commit & Push" });
    await user.type(await within(dialog).findByLabelText("Vault password"), "wrong password!");
    await user.click(within(dialog).getByRole("button", { name: "Unlock vault" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Wrong password. 4 attempts left");
    await user.type(within(dialog).getByLabelText("Vault password"), "correct horse battery");
    await user.click(within(dialog).getByRole("button", { name: "Unlock vault" }));
    await within(dialog).findByText(/Commit to main/);
    expect(vault.fetchFor).toHaveBeenCalledWith("i1");
    await user.type(within(dialog).getByLabelText("Commit message"), "Edit things");
    await user.click(within(dialog).getByRole("button", { name: /^Commit & Push/ }));
    await within(dialog).findByTestId("push-result");
    expect(gh.calls.every((c) => c.auth === undefined)).toBe(true);
    expect(document.body.innerHTML).not.toContain("correct horse battery");
  });

  it("cancel stops a push before the branch is touched", async () => {
    const user = userEvent.setup();
    const gh = fakeGitHub();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/git/trees") && init?.method === "POST") await gate;
      return gh.fn(input, init);
    });
    const { open, workspace } = await setup();
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Commit & Push" });
    await user.type(await within(dialog).findByLabelText("Paste token"), TOKEN);
    await user.click(within(dialog).getByRole("button", { name: "Check GitHub" }));
    await within(dialog).findByText(/Commit to main/);
    await user.type(within(dialog).getByLabelText("Commit message"), "Edit");
    await user.click(within(dialog).getByRole("button", { name: /^Commit & Push/ }));
    await user.click(await within(dialog).findByRole("button", { name: "Cancel push" }));
    release();
    await waitFor(() => expect(within(dialog).getByRole("button", { name: /^Commit & Push/ })).toBeEnabled());
    expect(gh.calls.some((c) => c.method === "PATCH" || c.path.endsWith("/git/refs"))).toBe(false);
    const project = workspace.projects.get(workspace.projects.activeProjectId!)!;
    expect(project.source?.commitSha).toBe(BASE);
  });
});
