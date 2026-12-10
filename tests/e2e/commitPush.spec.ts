import { createHash } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");
const BASE = "b".repeat(40);
const NEW = "e".repeat(40);
const TOKEN = "ghp_E2EPUSHSECRET1234567890";
const FILES: Record<string, string> = { "main.ts": "console.log('from github');\n", "lib/util.ts": "export const x = 1;\n" };
const blobSha = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");

interface Seen {
  method: string;
  path: string;
  body: any;
  auth: string | undefined;
}

type Mode = "ok" | "moved" | "bad-token";

async function mockGitHub(page: Page, mode: Mode = "ok"): Promise<Seen[]> {
  const seen: Seen[] = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const u = new URL(route.request().url());
    const f = FILES[decodeURIComponent(u.pathname.split("/").slice(4).join("/"))];
    return route.fulfill({ status: f === undefined ? 404 : 200, headers: cors, body: f ?? "" });
  });
  await page.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const u = new URL(req.url());
    const p = decodeURIComponent(u.pathname).replace("/repos/octo/hello", "");
    const method = req.method();
    if (method !== "GET" || p.startsWith("/git/ref/")) {
      seen.push({ method, path: p, body: req.postData() ? JSON.parse(req.postData()!) : undefined, auth: req.headers().authorization });
    }
    if (p === "") return json(route, { default_branch: "main", private: false, size: 1 });
    if (p === "/branches") return json(route, [{ name: "main" }]);
    if (p.startsWith("/commits/")) return route.fulfill({ status: 200, headers: cors, body: BASE });
    if (p === "/git/ref/heads/main") {
      if (mode === "bad-token") return json(route, { message: "Bad credentials" }, 401);
      return json(route, { object: { sha: mode === "moved" ? "f".repeat(40) : BASE } });
    }
    if (method === "GET" && p.startsWith("/git/commits/")) return json(route, { tree: { sha: "treeBase" } });
    if (method === "GET" && p.startsWith("/git/trees/")) {
      return json(route, {
        truncated: false,
        tree: Object.entries(FILES).map(([path, content], i) => ({
          path,
          mode: "100644",
          type: "blob",
          sha: i === 0 ? blobSha(content) : "0".repeat(40), // util.ts differs from its recorded sha, so it shows as changed
          size: content.length,
        })),
      });
    }
    if (method === "POST" && p === "/git/trees") return json(route, { sha: "treeNew" }, 201);
    if (method === "POST" && p === "/git/commits") return json(route, { sha: NEW }, 201);
    if (method === "PATCH" && p === "/git/refs/heads/main") return json(route, {});
    if (method === "POST" && p === "/git/refs") return json(route, {}, 201);
    if (method === "POST" && p === "/pulls") return json(route, { number: 9, html_url: "https://github.com/octo/hello/pull/9" }, 201);
    return json(route, { message: "unhandled" }, 404);
  });
  return seen;
}

async function menu(page: Page, projectName: string, item: RegExp) {
  if (isMobile(projectName)) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: item }).click();
  } else {
    await page.getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  }
}

async function importThenOpenPush(page: Page, projectName: string) {
  await page.goto("./");
  await menu(page, projectName, /Import from GitHub/);
  const imp = page.getByRole("dialog", { name: "Import from GitHub" });
  await imp.getByRole("textbox", { name: /Repository/ }).fill("octo/hello");
  await imp.getByRole("button", { name: "Load" }).click();
  await expect(imp.getByTestId("github-repo-summary")).toBeVisible();
  await imp.getByRole("button", { name: "Import" }).click();
  await expect(imp).toBeHidden();
  await menu(page, projectName, /Commit & Push/);
  const dialog = page.getByRole("dialog", { name: "Commit & Push" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("Commit & Push", () => {
  test("pushes the changed file to the branch with a one-time token", async ({ page }, info) => {
    const seen = await mockGitHub(page);
    const dialog = await importThenOpenPush(page, info.project.name);
    await expect(dialog.getByTestId("push-files")).toContainText("util.ts");
    await expect(dialog.getByTestId("push-files")).not.toContainText("main.ts");
    // Inputs stay at 16px so iOS does not zoom.
    const size = await dialog.getByLabel("Commit message").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
    await dialog.getByLabel("Paste token").fill(TOKEN);
    await dialog.getByRole("button", { name: "Check GitHub" }).click();
    await expect(dialog.getByText(/Commit to main/)).toBeVisible();
    await dialog.getByLabel("Commit message").fill("Update util");
    await dialog.getByRole("button", { name: /^Commit & Push/ }).click();
    await expect(dialog.getByTestId("push-result")).toContainText("Pushed to");
    await expect(dialog.getByRole("link", { name: /View the commit/ })).toHaveAttribute("href", `https://github.com/octo/hello/commit/${NEW}`);
    const writes = seen.filter((s) => s.method !== "GET");
    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual(["POST /git/trees", "POST /git/commits", "PATCH /git/refs/heads/main"]);
    expect(writes.find((w) => w.path === "/git/refs/heads/main")?.body).toMatchObject({ sha: NEW, force: false });
    expect(seen.every((s) => s.auth === `Bearer ${TOKEN}`)).toBe(true);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    // The token is not kept anywhere.
    const stored = await page.evaluate(async () => {
      const out: string[] = [JSON.stringify({ ...localStorage })];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((res) => {
          const r = indexedDB.open(name!);
          r.onsuccess = () => res(r.result);
        });
        for (const s of Array.from(db.objectStoreNames)) {
          out.push(JSON.stringify(await new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); })));
        }
        db.close();
      }
      return out.join("\n");
    });
    expect(stored).not.toContain(TOKEN);
  });

  test("a moved branch needs a new branch, and a pull request can be opened", async ({ page }, info) => {
    const seen = await mockGitHub(page, "moved");
    const dialog = await importThenOpenPush(page, info.project.name);
    await dialog.getByLabel("Paste token").fill(TOKEN);
    await dialog.getByRole("button", { name: "Check GitHub" }).click();
    await expect(dialog.getByText(/will not commit on top of it/)).toBeVisible();
    await expect(dialog.getByRole("radio", { name: /Commit to main/ })).toBeDisabled();
    await dialog.getByLabel("Commit message").fill("Update util\n\nWhy");
    await dialog.getByLabel("New branch name").fill("jspro/e2e");
    await dialog.getByRole("checkbox", { name: "Open a pull request" }).check();
    await dialog.getByRole("button", { name: /^Commit & Push/ }).click();
    await expect(dialog.getByRole("link", { name: "View pull request #9" })).toBeVisible();
    expect(seen.find((s) => s.method === "POST" && s.path === "/git/refs")?.body.ref).toBe("refs/heads/jspro/e2e");
    expect(seen.some((s) => s.method === "PATCH")).toBe(false);
    expect(seen.find((s) => s.path === "/pulls")?.body).toMatchObject({ head: "jspro/e2e", base: "main", title: "Update util" });
  });

  test("a rejected token is explained and nothing is written", async ({ page }, info) => {
    const seen = await mockGitHub(page, "bad-token");
    const dialog = await importThenOpenPush(page, info.project.name);
    await dialog.getByLabel("Paste token").fill(TOKEN);
    await dialog.getByRole("button", { name: "Check GitHub" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/token/i);
    expect(seen.some((s) => s.method !== "GET")).toBe(false);
  });
});
