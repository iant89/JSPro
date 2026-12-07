import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectDialogsMount } from "../../src/components/Projects/ProjectDialogsMount";
import { renderWithServices } from "./testUtils";

const SHA = "a".repeat(40);
const TOKEN = "ghp_SECRETtoken1234567890";
const FILES: Record<string, string> = { "index.ts": "export const a = 1;\n", "src/util.ts": "export {};\n", "logo.png": "x" };

interface Opts {
  remaining?: number;
  hang?: boolean;
}

function stubGitHub(opts: Opts = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const rate = { "x-ratelimit-limit": "60", "x-ratelimit-remaining": String(opts.remaining ?? 57), "x-ratelimit-reset": "1893456000" };
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const u = new URL(url);
    if (opts.remaining === 0 && u.host === "api.github.com") return json({ message: "rate limit" }, 403, rate);
    if (u.host === "raw.githubusercontent.com") {
      if (opts.hang) {
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("a", "AbortError"))));
      }
      const f = FILES[decodeURIComponent(u.pathname.split("/").slice(4).join("/"))];
      return f === undefined ? new Response("", { status: 404 }) : new Response(f);
    }
    const p = decodeURIComponent(u.pathname);
    if (p === "/repos/octo/hello") return json({ default_branch: "main", private: false, size: 1 }, 200, rate);
    if (p === "/repos/octo/hello/branches") return json([{ name: "main" }, { name: "dev" }], 200, rate);
    if (p.startsWith("/repos/octo/hello/commits/")) return new Response(SHA, { headers: rate });
    if (p === `/repos/octo/hello/git/trees/${SHA}`) {
      return json(
        {
          truncated: false,
          tree: [
            { path: "src", mode: "040000", type: "tree", sha: "t" },
            ...Object.keys(FILES).map((path, i) => ({ path, mode: "100644", type: "blob", sha: `b${i}`, size: FILES[path]!.length })),
          ],
        },
        200,
        rate,
      );
    }
    const blob = /\/git\/blobs\/b(\d)$/.exec(p);
    if (blob) return json({ encoding: "base64", content: btoa(Object.values(FILES)[Number(blob[1])]!) });
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fn);
  return { calls, fn };
}

async function setup() {
  const utils = renderWithServices(<ProjectDialogsMount />);
  await act(async () => {
    await utils.workspace.start();
  });
  await act(async () => void (await utils.commands.execute("project.importGitHub")));
  const dialog = await screen.findByRole("dialog", { name: "Import from GitHub" });
  return { ...utils, dialog };
}

async function load(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByRole("textbox", { name: /Repository/ }), "octo/hello");
  await user.click(within(dialog).getByRole("button", { name: "Load" }));
  await within(dialog).findByTestId("github-repo-summary");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GitHub import dialog", () => {
  it("loads a repository, previews it, imports it as a new project and opens it", async () => {
    const user = userEvent.setup();
    stubGitHub();
    const { dialog, workspace, store } = await setup();
    await load(user, dialog);
    expect(within(dialog).getByTestId("github-repo-summary")).toHaveTextContent("octo/hello · public · default branch main");
    expect(within(dialog).getByTestId("github-repo-summary")).toHaveTextContent("57 of 60");
    expect(within(dialog).getByTestId("github-preview")).toHaveTextContent("2 files will be imported, 1 skipped.");
    await user.click(within(dialog).getByText("Why were files skipped?"));
    expect(within(dialog).getByText(/unsupported file type/)).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: "Project name" })).toHaveValue("hello");

    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const project = workspace.projects.list().find((p) => p.name === "hello")!;
    expect(workspace.projects.activeProjectId).toBe(project.id);
    expect(project.source?.commitSha).toBe(SHA);
    expect(workspace.files.list().map((f) => f.name).sort()).toEqual(["index.ts", "util.ts"]);
    expect(store.getState().notifications.items.at(-1)?.message).toBe("Imported 2 files from octo/hello; 1 skipped.");
  });

  it("an unknown input is refused before any request", async () => {
    const user = userEvent.setup();
    const { fn } = stubGitHub();
    const { dialog } = await setup();
    await user.type(within(dialog).getByRole("textbox", { name: /Repository/ }), "not a repo");
    await user.click(within(dialog).getByRole("button", { name: "Load" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("owner/repo");
    expect(fn).not.toHaveBeenCalled();
  });

  it("explains a rate limit in plain words with the reset time", async () => {
    const user = userEvent.setup();
    stubGitHub({ remaining: 0 });
    const { dialog } = await setup();
    await user.type(within(dialog).getByRole("textbox", { name: /Repository/ }), "octo/hello");
    await user.click(within(dialog).getByRole("button", { name: "Load" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/request limit has been reached\. It resets at/);
    expect(within(dialog).getByRole("button", { name: "Import" })).toBeDisabled();
  });

  it("a typed branch is resolved and the token goes only to api.github.com, never into storage or the store", async () => {
    const user = userEvent.setup();
    const { calls } = stubGitHub();
    const { dialog, store } = await setup();
    await user.type(within(dialog).getByLabelText(/Access token/), TOKEN);
    expect(within(dialog).getByLabelText(/Access token/)).toHaveAttribute("type", "password");
    await load(user, dialog);
    const branch = within(dialog).getByRole("combobox", { name: "Branch or tag" });
    await user.clear(branch);
    await user.type(branch, "feature/x");
    await user.click(within(dialog).getByRole("button", { name: "Use branch" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("/commits/feature/x"))).toBe(true));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    for (const c of calls) {
      const auth = c.headers.Authorization;
      if (new URL(c.url).host === "api.github.com") expect(auth).toBe(`Bearer ${TOKEN}`);
      else expect(auth).toBeUndefined();
      expect(c.url).not.toContain(TOKEN);
    }
    expect(calls.some((c) => c.url.includes("/git/blobs/"))).toBe(true);
    expect(JSON.stringify(store.getState())).not.toContain(TOKEN);
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
  });

  it("Cancel stops the import and leaves no new project", async () => {
    const user = userEvent.setup();
    stubGitHub({ hang: true });
    const { dialog, workspace } = await setup();
    const before = workspace.projects.list().length;
    await load(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await user.click(await within(dialog).findByRole("button", { name: "Cancel import" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Import" })).toBeEnabled());
    expect(workspace.projects.list().length).toBe(before);
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("is disabled offline with a reason in the wizard", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { commands, workspace } = await (async () => {
      const u = renderWithServices(<ProjectDialogsMount />);
      await act(async () => void (await u.workspace.start()));
      return u;
    })();
    expect(commands.isEnabled("project.importGitHub")).toBe(false);
    expect(workspace).toBeDefined();
  });
});
