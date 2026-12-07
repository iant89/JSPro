import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");

async function replaceMainTs(page: Page, modKey: string, source: string) {
  const tab = page.getByRole("tab", { name: /^main\.ts/ });
  if (await tab.count()) await tab.click();
  else await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${modKey}+a`);
  await page.keyboard.insertText(source);
}

const run = (page: Page) => page.getByRole("button", { name: "Run", exact: true }).click();
const log = (page: Page) => page.getByRole("log", { name: "Console output" });

test.beforeEach(async ({ page }) => {
  await page.goto("./");
});

test.describe("P4-05 Console", () => {
  test("shows console output with expandable values, groups and a table", async ({ page }, testInfo) => {
    await replaceMainTs(
      page,
      mod(testInfo.project.name),
      'console.log("hello", { a: [1, 2] });\nconsole.group("G");\nconsole.warn("careful");\nconsole.groupEnd();\nconsole.table([{ n: 1 }, { n: 2 }]);',
    );
    await run(page);
    await expect(log(page)).toContainText("hello", { timeout: 60_000 });
    await expect(log(page)).toContainText("Warning: careful");
    await expect(page.getByRole("columnheader", { name: "n", exact: true })).toBeVisible();
    const obj = page.getByRole("button", { name: "{a: Array(2)}" });
    await obj.click();
    await expect(obj).toHaveAttribute("aria-expanded", "true");
    await expect(log(page)).toContainText("a:");
  });

  test("an uncaught error appears in the Console with a badge, and Clear empties it", async ({ page }, testInfo) => {
    await replaceMainTs(page, mod(testInfo.project.name), 'throw new RangeError("kaboom");');
    await run(page);
    await expect(log(page).getByText("RangeError: kaboom")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("img", { name: "Console: 1 error" })).toBeVisible();
    const more = page.getByRole("button", { name: "Console actions" });
    const box = await more.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    // The actions button floats over the output: it takes no layout space, so the log starts at the top of the
    // panel and the button overlaps it rather than pushing it down.
    const logBox = await log(page).boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(logBox!.y - 1);
    expect(box!.y).toBeLessThan(logBox!.y + logBox!.height);
    await more.click();
    const clear = page.getByRole("menuitem", { name: "Clear Console" });
    const menuBox = await page.getByRole("menu", { name: "Console" }).boundingBox();
    const vp = page.viewportSize()!;
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.y).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(vp.width);
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(vp.height);
    expect((await clear.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await clear.click();
    await expect(log(page).getByText("RangeError: kaboom")).toHaveCount(0);
  });

  test("output is replaced on each run unless Keep between runs is on", async ({ page }, testInfo) => {
    const key = mod(testInfo.project.name);
    await replaceMainTs(page, key, 'console.log("first");');
    await run(page);
    await expect(log(page)).toContainText("first", { timeout: 60_000 });
    await replaceMainTs(page, key, 'console.log("second");');
    await run(page);
    await expect(log(page)).toContainText("second", { timeout: 30_000 });
    await expect(log(page)).not.toContainText("first");

    await page.getByRole("button", { name: "Console actions" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Keep Console Between Runs" }).click();
    await replaceMainTs(page, key, 'console.log("third");');
    await run(page);
    await expect(log(page)).toContainText("third", { timeout: 30_000 });
    await expect(log(page)).toContainText("second");
  });
});
