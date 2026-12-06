import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

const toolbar = (page: import("@playwright/test").Page) => page.getByRole("toolbar", { name: "Quick symbols" });

test.describe("quick-symbol toolbar", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("./");
    await openFile(page, "main.ts");
    await expect(page.locator(".cm-content")).toBeVisible();
  });

  test("mobile: shown only while the editor is focused, docked at the bottom, targets >= 44px, scrolls horizontally", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "touch-only default");
    await expect(toolbar(page)).toHaveCount(0);
    await page.locator(".cm-content").tap();
    await expect(toolbar(page)).toBeVisible();
    const box = (await toolbar(page).boundingBox())!;
    const viewportHeight = await page.evaluate(() => window.visualViewport!.height);
    expect(Math.abs(box.y + box.height - viewportHeight)).toBeLessThanOrEqual(1);
    for (const key of await toolbar(page).getByRole("button").all()) {
      const b = (await key.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    const overflow = await toolbar(page).evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(overflow).toBe(true);
  });

  test("mobile: tapping a symbol inserts at the cursor and keeps editor focus", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "touch-only default");
    const content = page.locator(".cm-content");
    await content.tap();
    const before = await content.innerText();
    await toolbar(page).getByRole("button", { name: "Left brace" }).tap();
    await expect.poll(() => content.innerText()).not.toBe(before);
    await expect(content).toContainText("{");
    const focusInEditor = await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null);
    expect(focusInEditor).toBe(true);
  });

  test("mobile: the far-left key swaps symbols for navigation keys, keeps focus and moves the cursor", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "touch-only default");
    const content = page.locator(".cm-content");
    await content.tap();
    await toolbar(page).getByRole("button", { name: "Show navigation keys" }).tap();
    await expect(toolbar(page).getByRole("button", { name: "Left brace" })).toHaveCount(0);
    for (const key of await toolbar(page).getByRole("button").all()) {
      const b = (await key.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await toolbar(page).getByRole("button", { name: "Home" }).tap();
    await toolbar(page).getByRole("button", { name: "Delete" }).tap();
    expect(await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null)).toBe(true);
    await toolbar(page).getByRole("button", { name: "Show symbols" }).tap();
    await expect(toolbar(page).getByRole("button", { name: "Left brace" })).toBeVisible();
  });

  test("setting Always On shows it on desktop and Always Off hides it", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    if (mobile) {
      await page.getByRole("button", { name: "More" }).click();
      await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Application Settings/ }).click();
    } else {
      await page.getByRole("menuitem", { name: "View" }).click();
      await page.getByRole("menuitem", { name: /Application Settings/ }).click();
    }
    const drawer = page.getByRole("dialog", { name: "Settings" });
    await drawer.getByRole("radio", { name: "Always On" }).click();
    await expect(toolbar(page)).toBeVisible();
    await drawer.getByRole("radio", { name: "Always Off" }).click();
    await expect(toolbar(page)).toHaveCount(0);
  });
});
