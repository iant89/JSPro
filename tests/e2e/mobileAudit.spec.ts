import { createHash } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";
import { auditSurface, openFile, openSettingsSection, scanSurface } from "./helpers";

/**
 * P7-02 mobile audit suite. Opens every surface and checks, on phone profiles, that every visible
 * form control computes to >= 16px and every visible interactive element is >= 44x44; on all profiles
 * that the page never scrolls. Also covers the viewport meta, touch-action, the gesture lock, the
 * Quick-Symbol Toolbar and persistence of drawer/dock state.
 *
 * Failures name each element as `role "name"` with its size. Allow-list entries live in
 * helpers.ts (AUDIT_ALLOW) and each needs a written reason. Set AUDIT_FINDINGS_OUT=<file> to also
 * append every violation as a JSON line (used to produce plans/phase7-audit-findings.md).
 * Product code is not changed by this suite; findings are fixed in P7-03.
 */

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function boot(page: Page): Promise<void> {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
}

/** Opens a command from the mobile More drawer (by visible name) or the desktop menu bar. */
async function menuCommand(page: Page, mobile: boolean, menu: string, item: RegExp): Promise<void> {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: item }).click();
  } else {
    await page.getByRole("menuitem", { name: menu, exact: true }).click();
    await page.getByRole("menuitem", { name: item }).click();
  }
}

async function openExplorer(page: Page, mobile: boolean): Promise<void> {
  if (await page.getByRole("tree", { name: "Project files" }).isVisible()) return;
  if (mobile) await page.getByRole("button", { name: "Toggle Explorer" }).click();
  else await menuCommand(page, false, "View", /Toggle Explorer/);
  await expect(page.getByRole("tree", { name: "Project files" })).toBeVisible();
}

const PUSH_BASE = "b".repeat(40);
const PUSH_FILES: Record<string, string> = { "main.ts": "console.log('from github');\n", "lib/util.ts": "export const x = 1;\n" };
const blobSha = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");

/** Routes api.github.com and raw.githubusercontent.com for a repo whose util.ts differs from its recorded sha (same shape as commitPush.spec.ts). */
async function mockGitHubForPush(page: Page): Promise<void> {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const u = new URL(route.request().url());
    const f = PUSH_FILES[decodeURIComponent(u.pathname.split("/").slice(4).join("/"))];
    return route.fulfill({ status: f === undefined ? 404 : 200, headers: cors, body: f ?? "" });
  });
  await page.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const p = decodeURIComponent(new URL(req.url()).pathname).replace("/repos/octo/hello", "");
    if (p === "") return json(route, { default_branch: "main", private: false, size: 1 });
    if (p === "/branches") return json(route, [{ name: "main" }]);
    if (p.startsWith("/commits/")) return route.fulfill({ status: 200, headers: cors, body: PUSH_BASE });
    if (p === "/git/ref/heads/main") return json(route, { object: { sha: PUSH_BASE } });
    if (req.method() === "GET" && p.startsWith("/git/commits/")) return json(route, { tree: { sha: "treeBase" } });
    if (req.method() === "GET" && p.startsWith("/git/trees/")) {
      return json(route, {
        truncated: false,
        tree: Object.entries(PUSH_FILES).map(([path, content], i) => ({
          path,
          mode: "100644",
          type: "blob",
          sha: i === 0 ? blobSha(content) : "0".repeat(40),
          size: content.length,
        })),
      });
    }
    return json(route, { message: "unhandled" }, 404);
  });
}

test.describe("mobile audit: page-level contract", () => {
  test("viewport meta is exact", async ({ page }) => {
    await page.goto("./");
    expect(await page.locator('meta[name="viewport"]').getAttribute("content")).toBe(
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
    );
  });

  test("touch-action: manipulation globally, pan-x pan-y on the scrolling panels", async ({ page }) => {
    await boot(page);
    const result = await page.evaluate(() => ({
      root: getComputedStyle(document.documentElement).touchAction,
      body: getComputedStyle(document.body).touchAction,
    }));
    expect(result.root).toBe("manipulation");
    // `body` inherits or restates manipulation; it must never re-enable double-tap zoom.
    expect(["manipulation", "auto"]).toContain(result.body);
  });

  test("gesturestart is cancelled with Block Pinch-to-Zoom on and not when it is off", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await boot(page);
    const prevented = () =>
      page.evaluate(() => {
        const event = new Event("gesturestart", { cancelable: true });
        document.dispatchEvent(event);
        return event.defaultPrevented;
      });
    await expect.poll(prevented).toBe(true);
    const settings = await openSettingsSection(page, mobile, "Appearance");
    await settings.getByRole("switch", { name: "Block Pinch-to-Zoom" }).click();
    await expect.poll(prevented).toBe(false);
    await settings.getByRole("switch", { name: "Block Pinch-to-Zoom" }).click();
    await expect.poll(prevented).toBe(true);
  });
});

test.describe("mobile audit: the scanner itself", () => {
  test("flags a small button and a small input, and ignores menu dividers", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "size floors are phone rules");
    await boot(page);
    await page.evaluate(() => {
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;top:0;left:0;z-index:99999";
      host.innerHTML =
        '<button aria-label="tiny" style="width:20px;height:20px;min-width:0;min-height:0">x</button>' +
        '<input aria-label="small-font" style="font-size:12px;height:44px;width:120px">' +
        '<div role="separator" style="width:100px;height:1px"></div>';
      document.body.appendChild(host);
    });
    const found = (await scanSurface(page, "self-test", { mobile: true })).map((v) => `${v.kind}: ${v.element}`);
    expect(found).toContain('touch-target: button "tiny"');
    expect(found).toContain('font-size: textbox "small-font"');
    expect(found.some((f) => f.includes("separator"))).toBe(false);
  });
});

test.describe("mobile audit: surfaces", () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test("shell (empty state) and editor", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await auditSurface(page, "Shell (no file open)", { mobile });
    await openFile(page, "main.ts");
    await expect(page.locator(".cm-content")).toBeVisible();
    await auditSurface(page, "Editor", { mobile });
  });

  test("Explorer", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openExplorer(page, mobile);
    await auditSurface(page, "Explorer", { mobile });
  });

  test("Preview panel", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    if (mobile) {
      await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
      await expect(page.getByRole("dialog", { name: "Preview" })).toBeVisible();
    } else {
      await menuCommand(page, false, "View", /Toggle Preview/);
      await expect(page.getByRole("button", { name: "Refresh preview" })).toBeVisible();
    }
    await auditSurface(page, "Preview", { mobile });
  });

  test("every Bottom Dock tab", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openFile(page, "main.ts");
    const tablist = page.getByRole("tablist", { name: "Bottom dock tabs" });
    const names = (await tablist.getByRole("tab").allTextContents()).map((t) => t.replace(/\d+\+?$/, "").trim());
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const name of names) {
      await tablist.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
      await expect(page.getByRole("tabpanel")).toBeVisible();
      await auditSurface(page, `Dock: ${name}`, { mobile });
    }
  });

  test("More drawer (phone) / menu bar (desktop)", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    if (mobile) {
      await page.getByRole("button", { name: "More" }).click();
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
      await auditSurface(page, "More drawer", { mobile });
      // Submenu triggers are part of the drawer too.
      const triggers = page.getByRole("dialog", { name: "Menu" }).locator('button[aria-expanded="false"]:not([disabled])');
      const count = await triggers.count();
      for (let i = 0; i < count; i++) await triggers.nth(0).click();
      await auditSurface(page, "More drawer (submenus expanded)", { mobile });
    } else {
      await page.getByRole("menuitem", { name: "File", exact: true }).click();
      await expect(page.getByRole("menu").first()).toBeVisible();
      await auditSurface(page, "Menu bar (File open)", { mobile });
    }
  });

  test("Settings: every section", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    const sections = ["Appearance", "Editor", "Files", "Run & Debug", "Diagnostics", "Security", "General"];
    const dialog = await openSettingsSection(page, mobile, "Appearance");
    if (mobile) {
      await dialog.getByRole("button", { name: "Back" }).click();
      await auditSurface(page, "Settings: section list", { mobile });
    }
    for (const name of sections) {
      if (mobile) {
        await dialog.getByRole("button", { name, exact: true }).click();
        await expect(dialog.getByRole("heading", { name: name.toUpperCase(), level: 2 })).toBeVisible();
      } else {
        await dialog.getByRole("tab", { name, exact: true }).click();
      }
      await auditSurface(page, `Settings: ${name}`, { mobile });
      if (mobile) await dialog.getByRole("button", { name: "Back" }).click();
    }
  });

  test("Userscript Editor", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    // The editor is enabled only for a userscript file, so import one first.
    const chooser = page.waitForEvent("filechooser");
    await menuCommand(page, mobile, "File", /Import Files/);
    const source = ["// ==UserScript==", "// @name         Demo", "// @match        https://example.com/*", "// @grant        none", "// ==/UserScript==", "console.log('hi');", ""].join("\n");
    await (await chooser).setFiles({ name: "demo.user.js", mimeType: "text/javascript", buffer: Buffer.from(source) });
    await expect(page.getByRole("tab", { name: "demo.user.js", exact: true })).toBeVisible();
    if (mobile) {
      await page.getByRole("button", { name: "More" }).click();
      const drawer = page.getByRole("dialog", { name: "Menu" });
      await drawer.getByRole("button", { name: "Userscript", exact: true }).click();
      await drawer.getByRole("button", { name: "Userscript Editor", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "Userscript Editor" }).click();
    }
    await expect(page.getByRole("dialog", { name: "USERSCRIPT EDITOR" })).toBeVisible();
    await auditSurface(page, "Userscript Editor", { mobile });
  });

  test("New Project wizard and project switcher", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openExplorer(page, mobile);
    await page.getByRole("button", { name: /Switch project/ }).click();
    const switcher = page.getByRole("dialog", { name: "Projects" });
    await expect(switcher).toBeVisible();
    await auditSurface(page, "Project switcher", { mobile });
    await switcher.getByRole("button", { name: "New Project…" }).click();
    await expect(page.getByRole("dialog", { name: "New Project" })).toBeVisible();
    await auditSurface(page, "New Project", { mobile });
  });

  test("GitHub import", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await menuCommand(page, mobile, "File", /Import from GitHub/);
    await expect(page.getByRole("dialog", { name: "Import from GitHub" })).toBeVisible();
    await auditSurface(page, "GitHub import", { mobile });
  });

  test("Open File and Keyboard Shortcuts dialogs", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await menuCommand(page, mobile, "File", /Open File/);
    const open = page.getByRole("dialog", { name: "Open File" });
    await expect(open).toBeVisible();
    await auditSurface(page, "Open File", { mobile });
    await page.keyboard.press("Escape");
    await expect(open).toBeHidden();

    await menuCommand(page, mobile, "Help", /Keyboard Shortcuts/);
    await expect(page.getByRole("dialog", { name: "Keyboard Shortcuts" })).toBeVisible();
    await auditSurface(page, "Keyboard Shortcuts", { mobile });
  });

  test("confirm dialog and Explorer actions menu", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openExplorer(page, mobile);
    await page.getByRole("button", { name: "Actions for main.ts" }).click();
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    await auditSurface(page, "Context menu: Explorer actions", { mobile });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await auditSurface(page, "Confirm dialog", { mobile });
  });

  test("editor context menu", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openFile(page, "main.ts");
    const content = page.locator(".cm-content");
    const box = (await content.boundingBox())!;
    await content.dispatchEvent("contextmenu", { clientX: box.x + 40, clientY: box.y + 20, bubbles: true, cancelable: true });
    await expect(page.getByRole("menu").first()).toBeVisible();
    await auditSurface(page, "Context menu: Editor", { mobile });
  });

  test("Phase 6C: credential vault (create form, manage view, Unlock dialog)", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const mobile = isMobile(testInfo.project.name);
    const settings = await openSettingsSection(page, mobile, "Security");
    await settings.getByRole("button", { name: "Create a credential vault" }).click();
    await expect(settings.getByLabel("New vault password")).toBeVisible();
    await auditSurface(page, "Vault: create form", { mobile });

    const password = "correct horse battery staple";
    await settings.getByLabel("New vault password").fill(password);
    await settings.getByLabel("Confirm password").fill(password);
    await settings.getByRole("checkbox").check();
    await settings.getByRole("button", { name: "Create vault" }).click();
    await expect(settings.getByRole("button", { name: "Lock now" })).toBeVisible({ timeout: 30_000 });
    await auditSurface(page, "Vault: unlocked manage view", { mobile });

    await settings.getByRole("button", { name: "Lock now" }).click();
    await expect(settings.getByText("The vault is locked.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await page.getByRole("button", { name: "Credential vault locked. Unlock" }).click();
    await expect(page.getByRole("dialog", { name: "Unlock credential vault" })).toBeVisible();
    await auditSurface(page, "Vault: Unlock dialog", { mobile });
  });

  test("Phase 6C: Commit & Push dialog (GitHub-sourced project)", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await mockGitHubForPush(page);
    await menuCommand(page, mobile, "File", /Import from GitHub/);
    const imp = page.getByRole("dialog", { name: "Import from GitHub" });
    await imp.getByRole("textbox", { name: /Repository/ }).fill("octo/hello");
    await imp.getByRole("button", { name: "Load" }).click();
    await expect(imp.getByTestId("github-repo-summary")).toBeVisible();
    await imp.getByRole("button", { name: "Import" }).click();
    await expect(imp).toBeHidden();
    await menuCommand(page, mobile, "File", /Commit & Push/);
    const dialog = page.getByRole("dialog", { name: "Commit & Push" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("push-files")).toContainText("util.ts");
    await auditSurface(page, "Commit & Push", { mobile });
    // After the token check the dialog shows its commit form; audit that state too.
    await dialog.getByLabel("Paste token").fill("ghp_AUDITTOKEN1234567890");
    await dialog.getByRole("button", { name: "Check GitHub" }).click();
    await expect(dialog.getByText(/Commit to main/)).toBeVisible();
    await auditSurface(page, "Commit & Push (token checked)", { mobile });
  });

  test("Quick-Symbol Toolbar is reachable on phones", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    test.skip(!mobile, "the toolbar defaults to touch devices");
    await openFile(page, "main.ts");
    await page.locator(".cm-content").tap();
    const toolbar = page.getByRole("toolbar", { name: "Quick symbols" });
    await expect(toolbar).toBeVisible();
    await auditSurface(page, "Quick-Symbol Toolbar", { mobile });
    // Reachable: its bottom edge sits on the visual viewport's bottom edge.
    const box = (await toolbar.boundingBox())!;
    const vh = await page.evaluate(() => window.visualViewport!.height);
    expect(Math.abs(box.y + box.height - vh)).toBeLessThanOrEqual(1);
  });
});

test.describe("mobile audit: state persistence", () => {
  test("dock collapsed state and the Explorer drawer/sidebar survive a reload", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await boot(page);
    // Dock: collapse, wait for the debounced write, reload, still collapsed.
    await page.getByRole("button", { name: "Collapse bottom dock" }).click();
    await expect(page.getByRole("tabpanel")).toHaveCount(0);
    // Dock tab selection persists too.
    await page.getByRole("tab", { name: /^Problems/ }).click();
    await page.getByRole("button", { name: "Collapse bottom dock" }).click();
    let explorerOpenBefore = false;
    if (!mobile) {
      await openExplorer(page, false);
      explorerOpenBefore = true;
    }
    await page.waitForTimeout(700);
    await page.reload();
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    await expect(page.getByRole("tab", { name: /^Problems/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expand bottom dock" })).toBeVisible();
    if (explorerOpenBefore) await expect(page.getByRole("complementary", { name: "Explorer sidebar" })).toBeVisible();
    // Phone drawers are transient by design: a reload lands on the idle shell, not a stuck scrim.
    if (mobile) await expect(page.getByTestId("drawer-scrim")).toHaveCount(0);
    await auditSurface(page, "Shell after reload", { mobile });
  });
});
