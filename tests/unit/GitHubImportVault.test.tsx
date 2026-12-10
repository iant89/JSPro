import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { ProjectDialogsMount } from "../../src/components/Projects/ProjectDialogsMount";
import type { VaultClient } from "../../src/services/vault/VaultClient";
import { VaultError } from "../../src/services/vault/VaultClient";
import type { VaultItemMeta, VaultSnapshot } from "../../src/types/vault";
import { createServices } from "./testUtils";

const SHA = "c".repeat(40);
const TOKEN = "ghp_SESSIONtoken1234567890";
const PASSWORD = "correct horse battery staple";
const FILES: Record<string, string> = { "index.ts": "export const a = 1;\n" };
const ITEM: VaultItemMeta = { id: "item-1", label: "My GitHub", kind: "github-token", allowedOrigin: "https://api.github.com", createdAt: 1, lastUsedAt: null };

interface Call {
  url: string;
  via: "vault" | "page";
  auth: string | undefined;
}

function githubFetch(calls: Call[], via: Call["via"]) {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, via, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
    const p = decodeURIComponent(new URL(url).pathname);
    if (p === "/repos/octo/hello") return json({ default_branch: "main", private: true, size: 1 });
    if (p === "/repos/octo/hello/branches") return json([{ name: "main" }]);
    if (p.startsWith("/repos/octo/hello/commits/")) return new Response(SHA);
    if (p === `/repos/octo/hello/git/trees/${SHA}`) {
      return json({ truncated: false, tree: [{ path: "index.ts", mode: "100644", type: "blob", sha: "b0", size: 20 }] });
    }
    if (p.endsWith("/git/blobs/b0")) return json({ encoding: "base64", content: btoa(FILES["index.ts"]!) });
    return json({});
  });
}

/** A stand-in for VaultClient: the real one needs a worker and Argon2. Only the surface the dialog uses. */
function fakeVault(initial: VaultSnapshot, calls: Call[]) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  const set = (s: VaultSnapshot) => {
    snapshot = s;
    listeners.forEach((l) => l());
  };
  const fetchFor = vi.fn((id: string) => {
    const f = githubFetch(calls, "vault");
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (snapshot.status !== "unlocked") throw new VaultError("locked", "The credential vault is locked.");
      void id;
      return f(input, init);
    }) as typeof fetch;
  });
  const client = {
    subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
    getSnapshot: () => snapshot,
    unlock: vi.fn(async (pw: string) => {
      if (pw !== PASSWORD) throw new VaultError("wrong-password", "Wrong password. 4 attempts left before the vault is erased.", 4);
      set({ status: "unlocked", attemptsLeft: null, items: [ITEM] });
      return snapshot;
    }),
    add: vi.fn(async () => snapshot),
    fetchFor,
  };
  return { client: client as unknown as VaultClient, raw: client, lock: () => act(() => set({ status: "locked", attemptsLeft: 5, items: [] })) };
}

async function setup(snapshot: VaultSnapshot) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", githubFetch(calls, "page"));
  const vault = fakeVault(snapshot, calls);
  const services = createServices();
  render(
    <AppServicesProvider value={{ ...services, vault: vault.client }}>
      <ProjectDialogsMount />
    </AppServicesProvider>,
  );
  await act(async () => {
    await services.workspace.start();
  });
  await act(async () => void (await services.commands.execute("project.importGitHub")));
  const dialog = await screen.findByRole("dialog", { name: "Import from GitHub" });
  return { ...services, ...vault, calls, dialog };
}

async function load(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByRole("textbox", { name: /Repository/ }), "octo/hello");
  await user.click(within(dialog).getByRole("button", { name: "Load" }));
  await within(dialog).findByTestId("github-repo-summary");
}

const LOCKED: VaultSnapshot = { status: "locked", attemptsLeft: 5, items: [] };
const UNLOCKED: VaultSnapshot = { status: "unlocked", attemptsLeft: null, items: [ITEM] };
const UNLOCKED_EMPTY: VaultSnapshot = { status: "unlocked", attemptsLeft: null, items: [] };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GitHub import with the credential vault", () => {
  it("unlocks inline, imports with the saved token through the vault and never touches the page's fetch", async () => {
    const user = userEvent.setup();
    const { dialog, calls, raw, workspace } = await setup(LOCKED);
    await user.click(within(dialog).getByRole("button", { name: "Use saved token" }));
    await user.type(within(dialog).getByLabelText("Vault password"), "wrong password here");
    await user.click(within(dialog).getByRole("button", { name: /^Unlock/ }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Wrong password");
    await user.type(within(dialog).getByLabelText("Vault password"), PASSWORD);
    await user.click(within(dialog).getByRole("button", { name: /^Unlock/ }));
    await user.selectOptions(await within(dialog).findByRole("combobox", { name: "Saved token" }), "item-1");
    expect(within(dialog).getByLabelText(/Access token/)).toBeDisabled();

    await load(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(raw.fetchFor).toHaveBeenCalledWith("item-1");
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.via === "vault")).toBe(true);
    expect(calls.some((c) => c.url.includes("/git/blobs/"))).toBe(true);
    expect(calls.some((c) => c.url.includes("raw.githubusercontent.com"))).toBe(false);
    expect(calls.every((c) => c.auth === undefined)).toBe(true);
    expect(workspace.projects.list().some((p) => p.name === "hello")).toBe(true);
  });

  it("saves a typed token to the vault only after a successful import, to api.github.com only", async () => {
    const user = userEvent.setup();
    const { dialog, raw } = await setup(UNLOCKED_EMPTY);
    await user.type(within(dialog).getByLabelText(/Access token/), TOKEN);
    await user.click(within(dialog).getByRole("checkbox", { name: /Save this token to the vault/ }));
    const label = within(dialog).getByRole("textbox", { name: "Name for the saved token" });
    await user.clear(label);
    await user.type(label, "Work laptop");
    await load(user, dialog);
    expect(raw.add).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(raw.add).toHaveBeenCalledWith({ label: "Work laptop", kind: "github-token", allowedOrigin: "https://api.github.com", secret: TOKEN });
  });

  it("does not offer to save, and does not save, unless the box is ticked", async () => {
    const user = userEvent.setup();
    const { dialog, raw } = await setup(UNLOCKED_EMPTY);
    await user.type(within(dialog).getByLabelText(/Access token/), TOKEN);
    await load(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(raw.add).not.toHaveBeenCalled();
  });

  it("blocks Load and Import when the vault locks after a saved token was chosen, and the choice can be dropped", async () => {
    const user = userEvent.setup();
    const { dialog, lock } = await setup(UNLOCKED);
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Saved token" }), "item-1");
    await lock();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("vault is locked");
    expect(within(dialog).getByRole("button", { name: "Load" })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Don’t use it" }));
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await user.type(within(dialog).getByRole("textbox", { name: /Repository/ }), "octo/hello");
    expect(within(dialog).getByRole("button", { name: "Load" })).toBeEnabled();
  });

  it("shows a vault failure in plain words instead of a network error", async () => {
    const user = userEvent.setup();
    const { dialog, raw } = await setup(UNLOCKED);
    raw.fetchFor.mockImplementation((() => async () => {
      throw new VaultError("locked", "The credential vault is locked.");
    }) as never);
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Saved token" }), "item-1");
    await user.type(within(dialog).getByRole("textbox", { name: /Repository/ }), "octo/hello");
    await user.click(within(dialog).getByRole("button", { name: "Load" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The credential vault is locked.");
  });
});
