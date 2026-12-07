import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");
const content = (page: Page) => page.locator(".cm-content");

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await openFile(page, "main.ts");
  await expect(content(page)).toBeVisible();
});

test.describe("autocomplete", () => {
  test("offers TypeScript members from the compiler worker in a touch-sized popup", async ({ page }, testInfo) => {
    await content(page).click();
    await page.keyboard.press(`${mod(testInfo.project.name)}+End`);
    await page.keyboard.type("\nconst jsproList: number[] = [];\njsproList.pu");
    const popup = page.locator(".cm-tooltip-autocomplete");
    await expect(popup).toBeVisible({ timeout: 15_000 });
    const push = popup.locator("li", { hasText: "push" }).first();
    await expect(push).toBeVisible();
    const box = await push.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    const fontSize = await push.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);

    // Tapping an option inserts it.
    await push.click();
    await expect(page.locator(".cm-activeLine")).toContainText("jsproList.push");
  });
});
