import { expect, test, type Page } from "@playwright/test";
import { openFile } from "../e2e/helpers";

/**
 * Smoke checks for a built or deployed JSPro (P8-02). Run against the live site with
 * SMOKE_URL=https://iant89.github.io/JSPro/ (and EXPECTED_VERSION=<commit sha>), or locally against `vite preview`.
 */

const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");
const isMobile = (projectName: string) => projectName !== "desktop-chromium";
const EXPECTED_VERSION = process.env.EXPECTED_VERSION?.trim() || undefined;
const VIEWPORT_META = "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover";

interface Watch {
  failures: string[];
  pageErrors: string[];
  urls: string[];
}

/** Records every failed or non-2xx/3xx response and every uncaught page error, for any page of the context. */
function watch(page: Page): Watch {
  const w: Watch = { failures: [], pageErrors: [], urls: [] };
  page.on("response", (r) => {
    w.urls.push(r.url());
    if (r.status() >= 400) w.failures.push(`${r.status()} ${r.url()}`);
  });
  page.on("requestfailed", (r) => w.failures.push(`failed ${r.url()} (${r.failure()?.errorText ?? "unknown"})`));
  page.on("pageerror", (e) => w.pageErrors.push(String(e)));
  return w;
}

async function replaceMainTs(page: Page, modKey: string, source: string) {
  const tab = page.getByRole("tab", { name: /^main\.ts/ });
  if (await tab.count()) await tab.click();
  else await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${modKey}+a`);
  await page.keyboard.insertText(source);
}

test.describe("deployed site smoke", () => {
  for (const entry of ["./", "./index.html"]) {
    test(`${entry} loads with every asset returning 200 and no page errors`, async ({ page }) => {
      const w = watch(page);
      await page.goto(entry);
      await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled({ timeout: 60_000 });
      // The app shell is up: a fresh profile has no open tabs, so the project's files are listed.
      await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
      await page.waitForLoadState("networkidle");

      expect(w.failures, "failed or non-OK requests").toEqual([]);
      expect(w.pageErrors, "uncaught page errors").toEqual([]);
      expect(w.urls.some((u) => /\.js(\?|$)/.test(u)), "a script was loaded").toBe(true);
      expect(w.urls.some((u) => /\.css(\?|$)/.test(u)), "a stylesheet was loaded").toBe(true);

      // Favicon: whatever <link rel=icon> points at must resolve (it is not always fetched by headless browsers).
      const icon = await page.locator('link[rel~="icon"]').first().getAttribute("href");
      if (icon) {
        const res = await page.request.get(new URL(icon, page.url()).toString());
        expect(res.status(), `favicon ${icon}`).toBe(200);
      }
    });
  }

  test("version.json is valid and matches the expected build", async ({ request, baseURL }) => {
    const res = await request.get(new URL("version.json", baseURL).toString(), { headers: { "cache-control": "no-cache" } });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { version?: unknown };
    expect(typeof body.version).toBe("string");
    expect(body.version).not.toBe("");
    expect(body.version).not.toBe("dev");
    if (EXPECTED_VERSION) expect(body.version).toBe(EXPECTED_VERSION);
  });

  test("the Compiler worker starts and a type error shows in Problems", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const w = watch(page);
    await page.goto("./");
    await replaceMainTs(page, mod(testInfo.project.name), "const answer: number = 'not a number';");
    const problemsTab = page.getByRole("tab", { name: /^Problems/ });
    await expect(problemsTab.getByRole("img", { name: /Problems: \d+ errors?/ })).toBeVisible({ timeout: 90_000 });
    expect(w.urls.some((u) => /worker/i.test(u) && /\.js(\?|$)/.test(u)), "a worker chunk was loaded").toBe(true);
    expect(w.failures).toEqual([]);
    expect(w.pageErrors).toEqual([]);
  });

  test("Run prints to the Console from the Execution worker", async ({ page }, testInfo) => {
    await page.goto("./");
    await replaceMainTs(page, mod(testInfo.project.name), 'console.log("smoke-ok", 6 * 7);');
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page.getByRole("log", { name: "Console output" })).toContainText("smoke-ok", { timeout: 60_000 });
    await expect(page.getByRole("status").first()).toContainText(/Completed/, { timeout: 60_000 });
  });

  test("Preview renders index.html in the sandboxed frame", async ({ page }, testInfo) => {
    await page.goto("./");
    if (isMobile(testInfo.project.name)) await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
    else await page.getByRole("button", { name: "Open Preview" }).click();
    const frame = page.locator('iframe[title="Live preview"]');
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-modals allow-forms", { timeout: 60_000 });
    await expect(page.frameLocator('iframe[title="Live preview"]').getByRole("heading", { name: "Hello" })).toBeVisible({
      timeout: 60_000,
    });
  });

  test("an edit survives a reload and a cache-bypassing reload (IndexedDB)", async ({ page }, testInfo) => {
    const m = mod(testInfo.project.name);
    await page.goto("./");
    await openFile(page, "main.ts");
    await page.locator(".cm-content").click();
    await page.keyboard.press(`${m}+End`);
    await page.keyboard.type("// smoke-persist");
    await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible({ timeout: 15_000 }); // autosaved
    await page.waitForTimeout(1200); // debounced session write

    await page.reload();
    await expect(page.locator(".cm-content")).toContainText("// smoke-persist", { timeout: 30_000 });

    // Hard reload: skip the HTTP cache for the document and every subresource, as Ctrl+Shift+R does.
    await page.context().route("**/*", (route) => route.continue({ headers: { ...route.request().headers(), "cache-control": "no-cache", pragma: "no-cache" } }));
    await page.reload();
    await page.context().unroute("**/*");
    await expect(page.locator(".cm-content")).toContainText("// smoke-persist", { timeout: 30_000 });
  });

  test("phones: the viewport meta is exact and the page itself does not scroll", async ({ page }, testInfo) => {
    await page.goto("./");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", VIEWPORT_META);
    if (!isMobile(testInfo.project.name)) return;
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled({ timeout: 60_000 });
    const scroll = await page.evaluate(() => {
      const el = document.scrollingElement ?? document.documentElement;
      return { sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth };
    });
    expect(scroll.sh).toBeLessThanOrEqual(scroll.ch + 1);
    expect(scroll.sw).toBeLessThanOrEqual(scroll.cw + 1);
  });
});
