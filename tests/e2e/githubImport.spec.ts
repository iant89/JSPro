import { expect, test, type Page, type Route } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");
const SHA = "b".repeat(40);
const TOKEN = "ghp_E2ESECRET1234567890";
const FILES: Record<string, string> = { "main.ts": "console.log('from github');\n", "lib/util.ts": "export const x = 1;\n", "logo.png": "x" };

interface Seen {
  host: string;
  auth: string | undefined;
}

async function mockGitHub(page: Page, mode: "ok" | "rate-limit" | "slow" = "ok"): Promise<Seen[]> {
  const seen: Seen[] = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
  const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: "application/json", headers: { ...cors, ...headers }, body: JSON.stringify(body) });
  const handler = async (route: Route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const u = new URL(req.url());
    seen.push({ host: u.host, auth: req.headers().authorization });
    if (u.host === "raw.githubusercontent.com") {
      if (mode === "slow") await new Promise((r) => setTimeout(r, 30_000)).catch(() => undefined);
      const f = FILES[decodeURIComponent(u.pathname.split("/").slice(4).join("/"))];
      return route.fulfill({ status: f === undefined ? 404 : 200, headers: cors, body: f ?? "" });
    }
    if (mode === "rate-limit") {
      return json(route, { message: "limit" }, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-limit": "60", "x-ratelimit-reset": "1893456000" });
    }
    const p = decodeURIComponent(u.pathname);
    if (p === "/repos/octo/hello") return json(route, { default_branch: "main", private: req.headers().authorization !== undefined, size: 1 });
    if (p === "/repos/octo/hello/branches") return json(route, [{ name: "main" }]);
    if (p.startsWith("/repos/octo/hello/commits/")) return route.fulfill({ status: 200, headers: cors, body: SHA });
    if (p === `/repos/octo/hello/git/trees/${SHA}`) {
      return json(route, {
        truncated: false,
        tree: Object.keys(FILES).map((path, i) => ({ path, mode: "100644", type: "blob", sha: `b${i}`, size: FILES[path]!.length })),
      });
    }
    const blob = /\/git\/blobs\/b(\d)$/.exec(p);
    if (blob) return json(route, { encoding: "base64", content: Buffer.from(Object.values(FILES)[Number(blob[1])]!).toString("base64") });
    return json(route, {}, 404);
  };
  await page.route("https://api.github.com/**", handler);
  await page.route("https://raw.githubusercontent.com/**", handler);
  return seen;
}

async function openImport(page: Page, projectName: string) {
  if (isMobile(projectName)) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Import from GitHub/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: /Import from GitHub/ }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Import from GitHub" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function load(dialog: ReturnType<Page["getByRole"]>) {
  await dialog.getByRole("textbox", { name: /Repository/ }).fill("octo/hello");
  await dialog.getByRole("button", { name: "Load" }).click();
  await expect(dialog.getByTestId("github-repo-summary")).toBeVisible();
}

test.describe("GitHub import", () => {
  test("public import creates a project from raw.githubusercontent.com and opens it", async ({ page }, info) => {
    const seen = await mockGitHub(page);
    await page.goto("./");
    const dialog = await openImport(page, info.project.name);
    await load(dialog);
    await expect(dialog.getByTestId("github-preview")).toContainText("2 files will be imported, 1 skipped.");
    await dialog.getByRole("button", { name: "Import" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible();
    expect(seen.some((s) => s.host === "raw.githubusercontent.com")).toBe(true);
    expect(seen.every((s) => s.auth === undefined)).toBe(true);
  });

  test("a token goes only to api.github.com, is never persisted, and imports through the blobs API", async ({ page }, info) => {
    const seen = await mockGitHub(page);
    await page.goto("./");
    const dialog = await openImport(page, info.project.name);
    await dialog.getByLabel(/Access token/).fill(TOKEN);
    await load(dialog);
    await expect(dialog.getByTestId("github-repo-summary")).toContainText("private");
    await dialog.getByRole("button", { name: "Import" }).click();
    await expect(dialog).toBeHidden();
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      if (s.host === "api.github.com") expect(s.auth).toBe(`Bearer ${TOKEN}`);
      else expect(s.auth).toBeUndefined();
    }
    expect(seen.some((s) => s.host === "raw.githubusercontent.com")).toBe(false);
    const stored = await page.evaluate(async () => {
      const out: string[] = [JSON.stringify({ ...localStorage }), location.href];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((res) => {
          const r = indexedDB.open(name!);
          r.onsuccess = () => res(r.result);
        });
        for (const store of Array.from(db.objectStoreNames)) {
          out.push(
            JSON.stringify(
              await new Promise((res) => {
                const r = db.transaction(store).objectStore(store).getAll();
                r.onsuccess = () => res(r.result);
              }),
            ),
          );
        }
        db.close();
      }
      return out.join("\n");
    });
    expect(stored).not.toContain(TOKEN);
  });

  test("a rate limit is explained with its reset time", async ({ page }, info) => {
    await mockGitHub(page, "rate-limit");
    await page.goto("./");
    const dialog = await openImport(page, info.project.name);
    await dialog.getByRole("textbox", { name: /Repository/ }).fill("octo/hello");
    await dialog.getByRole("button", { name: "Load" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/request limit has been reached\. It resets at/);
  });

  test("Cancel during the download leaves no new project", async ({ page }, info) => {
    await mockGitHub(page, "slow");
    await page.goto("./");
    const dialog = await openImport(page, info.project.name);
    await load(dialog);
    await dialog.getByRole("button", { name: "Import" }).click();
    await dialog.getByRole("button", { name: "Cancel import" }).click();
    await expect(dialog.getByRole("button", { name: "Import" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Close" }).click();
    if (info.project.name.startsWith("mobile-")) {
      await page.getByRole("button", { name: "Toggle Explorer" }).click();
    } else {
      await page.getByRole("menuitem", { name: "View" }).click();
      await page.getByRole("menuitem", { name: /Toggle Explorer/ }).click();
    }
    await page.getByRole("button", { name: /Switch project/ }).click();
    const list = page.getByRole("dialog", { name: "Projects" });
    await expect(list.getByRole("button", { name: /^hello/ })).toHaveCount(0);
  });

  test("a token saved to the vault is reused for the next import, sent by the vault, and never stored in plain", async ({ page }, info) => {
    const seen = await mockGitHub(page);
    await page.goto("./");
    let dialog = await openImport(page, info.project.name);
    await dialog.getByRole("button", { name: "Create a vault to save tokens" }).click();
    await dialog.getByLabel("New vault password").fill("correct horse battery staple");
    await dialog.getByLabel("Confirm password").fill("correct horse battery staple");
    await dialog.getByRole("checkbox", { name: /cannot be recovered/ }).check();
    await dialog.getByRole("button", { name: "Create vault" }).click();
    await dialog.getByLabel(/Access token/).fill(TOKEN);
    await dialog.getByRole("checkbox", { name: /Save this token to the vault/ }).check();
    await load(dialog);
    await dialog.getByRole("button", { name: "Import" }).click();
    await expect(dialog).toBeHidden();

    // Second import: pick the saved token. The page never sees it; the vault worker adds the header.
    seen.length = 0;
    dialog = await openImport(page, info.project.name);
    await expect(dialog.getByLabel(/Access token/)).toHaveValue("");
    await dialog.getByRole("combobox", { name: "Saved token" }).selectOption({ label: "GitHub token" });
    await dialog.getByRole("textbox", { name: /Repository/ }).fill("octo/hello");
    await dialog.getByRole("button", { name: "Load" }).click();
    await expect(dialog.getByTestId("github-repo-summary")).toContainText("private");
    await dialog.getByRole("textbox", { name: "Project name" }).fill("hello saved");
    await dialog.getByRole("button", { name: "Import" }).click();
    await expect(dialog).toBeHidden();
    expect(seen.some((s) => s.host === "api.github.com" && s.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(seen.some((s) => s.host === "raw.githubusercontent.com")).toBe(false);

    const stored = await page.evaluate(async () => {
      const out: string[] = [JSON.stringify({ ...localStorage })];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((res) => {
          const r = indexedDB.open(name!);
          r.onsuccess = () => res(r.result);
        });
        for (const store of Array.from(db.objectStoreNames)) {
          out.push(
            JSON.stringify(
              await new Promise((res) => {
                const r = db.transaction(store).objectStore(store).getAll();
                r.onsuccess = () => res(r.result);
              }),
            ),
          );
        }
        db.close();
      }
      return out.join("\n");
    });
    expect(stored).not.toContain(TOKEN);
  });
});
