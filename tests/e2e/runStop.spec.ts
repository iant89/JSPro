import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");
const status = (page: Page) => page.getByRole("status").first();

async function replaceMainTs(page: Page, modKey: string, source: string) {
  const tab = page.getByRole("tab", { name: /^main\.ts/ });
  if (await tab.count()) await tab.click();
  else await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${modKey}+a`);
  await page.keyboard.insertText(source);
}

test.beforeEach(async ({ page }) => {
  await page.goto("./");
});

test.describe("P4-04 Run and Stop", () => {
  test("runs the starter project to completion and shows the duration", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(status(page)).toContainText(/Completed · .*main\.ts · \d/, { timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  });

  test("Stop ends an infinite loop, and the project can run again", async ({ page }, testInfo) => {
    await replaceMainTs(page, mod(testInfo.project.name), "while (true) {}");
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(status(page)).toContainText("Running", { timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(status(page)).toContainText(/Completed · .*stopped/);
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeDisabled();

    // The page is still responsive and a clean re-run works.
    await replaceMainTs(page, mod(testInfo.project.name), "const x: number = 1;");
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(status(page)).toContainText(/Completed · main\.ts · \d/, { timeout: 30_000 });
    await expect(status(page)).not.toContainText("stopped");
  });

  test("a thrown error ends as Failed and shows the message", async ({ page }, testInfo) => {
    await replaceMainTs(page, mod(testInfo.project.name), 'throw new RangeError("kaboom");');
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(status(page)).toContainText("Failed", { timeout: 60_000 });
    // The Console tab lists the error too, so look in the status bar.
    await expect(page.getByTitle("kaboom")).toHaveText("RangeError: kaboom");
  });

  test("F5 runs and Shift+F5 stops on desktop", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile-"), "keyboard shortcuts are a desktop path");
    await replaceMainTs(page, mod(testInfo.project.name), "setInterval(() => {}, 100);");
    await page.keyboard.press("F5");
    await expect(status(page)).toContainText("Completed", { timeout: 60_000 });
    await expect(status(page)).toContainText("worker still running");
    await page.keyboard.press("Shift+F5");
    await expect(status(page)).not.toContainText("worker still running");
  });
});
