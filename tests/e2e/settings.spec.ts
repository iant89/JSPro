import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function openSettings(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Application Settings/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Application Settings/ }).click();
  }
  const drawer = page.getByRole("dialog", { name: "Settings" });
  await expect(drawer).toBeVisible();
  return drawer;
}

/** Dispatches a cancelable gesturestart on document and reports whether the app cancelled it. */
const gesturePrevented = (page: Page) =>
  page.evaluate(() => {
    const event = new Event("gesturestart", { cancelable: true });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  });

test.describe("settings drawer", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  });

  test("opens from the menu and closes with Escape", async ({ page }, testInfo) => {
    const drawer = await openSettings(page, isMobile(testInfo.project.name));
    await expect(drawer.getByText("More settings appear as features land.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  });

  test("Block Pinch-to-Zoom toggles the gesturestart lock live and persists across reload", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await expect.poll(() => gesturePrevented(page)).toBe(true);
    let drawer = await openSettings(page, mobile);
    const toggle = drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => gesturePrevented(page)).toBe(false);
    await toggle.click();
    await expect.poll(() => gesturePrevented(page)).toBe(true);
    await toggle.click();
    await expect.poll(() => gesturePrevented(page)).toBe(false);

    // Persistence is debounced (~300ms).
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    await expect.poll(() => gesturePrevented(page)).toBe(false);
    drawer = await openSettings(page, mobile);
    await expect(drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" })).toHaveAttribute("aria-checked", "false");
  });

  test("editor font size is applied to the editor area and persists", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openFile(page, "main.ts");
    const drawer = await openSettings(page, mobile);
    await drawer.getByLabel("Editor font size (px)").fill("20");
    await page.keyboard.press("Escape");
    const size = () => page.locator(".cm-content").evaluate((el) => getComputedStyle(el).fontSize);
    await expect.poll(size).toBe("20px");
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible(); // restored on reload
    await expect.poll(size).toBe("20px");
  });

  test("mobile: font size below 16 is clamped with a warning", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "mobile floor");
    await openFile(page, "main.ts");
    const drawer = await openSettings(page, true);
    await drawer.getByLabel("Editor font size (px)").fill("12");
    await expect(drawer.getByRole("alert")).toContainText("16px");
    await page.keyboard.press("Escape");
    await expect
      .poll(() => page.locator(".cm-content").evaluate((el) => getComputedStyle(el).fontSize))
      .toBe("16px");
  });

  test("reset all settings asks for confirmation", async ({ page }, testInfo) => {
    const drawer = await openSettings(page, isMobile(testInfo.project.name));
    const toggle = drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" });
    await toggle.click();
    await drawer.getByRole("button", { name: "Reset all settings" }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await drawer.getByRole("button", { name: "Confirm reset" }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  test("mobile: touch targets are 44px and text controls are 16px inside the drawer", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "mobile audit");
    const drawer = await openSettings(page, true);
    await drawer.getByRole("button", { name: "Reset all settings" }).click();
    const report = await drawer.evaluate((root) => {
      const bad: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>("button, input, select, textarea, [role=switch]")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) bad.push(`${el.tagName} ${el.textContent ?? ""} ${r.width}x${r.height}`);
        if (el.matches("input, select, textarea") && parseFloat(getComputedStyle(el).fontSize) < 16) {
          bad.push(`font ${el.tagName}`);
        }
      }
      const de = document.documentElement;
      return { bad, pageOverflow: de.scrollHeight - de.clientHeight };
    });
    expect(report.bad).toEqual([]);
    expect(report.pageOverflow).toBeLessThanOrEqual(0);
  });
});
