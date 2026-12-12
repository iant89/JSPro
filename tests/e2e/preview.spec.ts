import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");
const isMobile = (projectName: string) => projectName !== "desktop-chromium";

async function replaceMainTs(page: Page, modKey: string, source: string) {
  const tab = page.getByRole("tab", { name: /^main\.ts/ });
  if (await tab.count()) await tab.click();
  else await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${modKey}+a`);
  await page.keyboard.insertText(source);
}

async function openPreview(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
  else await page.getByRole("button", { name: "Open Preview" }).click();
}

/** The starter project has an index.html without a script; delete it so Create index.html writes one linking main.ts. */
async function deleteIndexHtml(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole("button", { name: "Toggle Explorer" }).click();
  else if (!(await page.getByRole("heading", { name: "EXPLORER" }).isVisible())) {
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Toggle Explorer/ }).click();
  }
  await expect(page.getByRole("tree", { name: "Project files" })).toBeVisible();
  await page.getByRole("treeitem", { name: "index.html" }).click();
  await page.getByRole("button", { name: "Actions for index.html" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("treeitem", { name: "index.html", exact: true })).toHaveCount(0);
  if (mobile) await page.getByRole("button", { name: "Close Explorer" }).click();
}

const log = (page: Page) => page.getByRole("log", { name: "Console output" });

test.beforeEach(async ({ page }) => {
  await page.goto("./");
});

test.describe("P4-06 live preview", () => {
  test("no index.html offers one-tap create, then renders it and runs main.ts with console output", async ({
    page,
  }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await replaceMainTs(
      page,
      mod(testInfo.project.name),
      'const msg: string = "rendered by main.ts";\ndocument.getElementById("app")!.textContent = msg;\nconsole.log("from preview", { a: [1, 2] });',
    );
    await deleteIndexHtml(page, mobile);
    await openPreview(page, mobile);
    await expect(page.getByText("no index.html")).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Create index.html" }).click();

    const frame = page.frameLocator('iframe[title="Live preview"]');
    await expect(frame.locator("#app")).toHaveText("rendered by main.ts", { timeout: 60_000 });
    await expect(page.locator('iframe[title="Live preview"]')).toHaveAttribute(
      "sandbox",
      "allow-scripts allow-modals allow-forms",
    );

    // On a phone the drawer covers the Console but it stays in the page; closing it would discard the frame.
    await expect(log(page)).toContainText("from preview", { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "{a: Array(2)}" })).toBeVisible();
  });

  test("auto-refresh re-renders after an edit, and Refresh works with auto-refresh off", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "the editor is covered by the preview drawer on phones");
    await replaceMainTs(page, mod(testInfo.project.name), 'document.getElementById("app")!.textContent = "one";');
    await deleteIndexHtml(page, false);
    await openPreview(page, false);
    await page.getByRole("button", { name: "Create index.html" }).click();
    const frame = page.frameLocator('iframe[title="Live preview"]');
    await expect(frame.locator("#app")).toHaveText("one", { timeout: 60_000 });

    await replaceMainTs(page, mod(testInfo.project.name), 'document.getElementById("app")!.textContent = "two";');
    await expect(frame.locator("#app")).toHaveText("two", { timeout: 30_000 });

    await page.getByRole("button", { name: "Auto-refresh" }).click();
    await expect(page.getByRole("button", { name: "Auto-refresh" })).toHaveAttribute("aria-pressed", "false");
    await replaceMainTs(page, mod(testInfo.project.name), 'document.getElementById("app")!.textContent = "three";');
    await expect(page.getByText("Out of date")).toBeVisible();
    await expect(frame.locator("#app")).toHaveText("two");
    await page.getByRole("button", { name: "Refresh preview" }).click();
    await expect(frame.locator("#app")).toHaveText("three", { timeout: 30_000 });
  });

  test("a runtime error in the page reaches the Console", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await replaceMainTs(page, mod(testInfo.project.name), 'throw new RangeError("preview kaboom");');
    await deleteIndexHtml(page, mobile);
    await openPreview(page, mobile);
    await page.getByRole("button", { name: "Create index.html" }).click();
    await expect(log(page)).toContainText("preview kaboom", { timeout: 30_000 });
  });
});
