import { expect, test, type Locator, type Page } from "@playwright/test";
import { openFile, openSettingsSection } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

/** Dispatches a cancelable gesturestart on document and reports whether the app cancelled it. */
const gesturePrevented = (page: Page) =>
  page.evaluate(() => {
    const event = new Event("gesturestart", { cancelable: true });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  });

test.describe("settings dialog", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  });

  test("opens from the menu and closes with Escape", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    const drawer = await openSettingsSection(page, mobile, "Appearance");
    await expect(drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  });

  test("every section opens and the phone Back button returns to the list", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    const sections = ["Appearance", "Editor", "Files", "Run & Debug", "Diagnostics", "Security", "General"];
    const dialog = await openSettingsSection(page, mobile, "Appearance");
    if (mobile) await dialog.getByRole("button", { name: "Back" }).click();
    for (const name of sections) {
      if (mobile) {
        await expect(dialog.getByRole("navigation", { name: "Settings sections" })).toBeVisible();
        await dialog.getByRole("button", { name, exact: true }).click();
        await expect(dialog.getByRole("heading", { name: name.toUpperCase(), level: 2 })).toBeVisible();
        await dialog.getByRole("button", { name: "Back" }).click();
      } else {
        await dialog.getByRole("tab", { name, exact: true }).click();
        await expect(dialog.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
        await expect(dialog.getByRole("heading", { name, level: 3, exact: true })).toBeVisible();
      }
    }
  });

  test("Block Pinch-to-Zoom toggles the gesturestart lock live and persists across reload", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await expect.poll(() => gesturePrevented(page)).toBe(true);
    let drawer = await openSettingsSection(page, mobile, "Appearance");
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
    drawer = await openSettingsSection(page, mobile, "Appearance");
    await expect(drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" })).toHaveAttribute("aria-checked", "false");
  });

  test("editor font size is applied to the editor area and persists", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await openFile(page, "main.ts");
    const drawer = await openSettingsSection(page, mobile, "Editor");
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
    const drawer = await openSettingsSection(page, true, "Editor");
    await drawer.getByLabel("Editor font size (px)").fill("12");
    await expect(drawer.getByRole("alert")).toContainText("16px");
    await page.keyboard.press("Escape");
    await expect
      .poll(() => page.locator(".cm-content").evaluate((el) => getComputedStyle(el).fontSize))
      .toBe("16px");
  });

  test("reset all settings asks for confirmation", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    const drawer = await openSettingsSection(page, mobile, "Appearance");
    const toggle = drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await goToSection(drawer, mobile, "General", true);
    await drawer.getByRole("button", { name: "Reset all settings" }).click();
    await drawer.getByRole("button", { name: "Confirm reset" }).click();
    await goToSection(drawer, mobile, "Appearance", true);
    await expect(drawer.getByRole("switch", { name: "Block Pinch-to-Zoom" })).toHaveAttribute("aria-checked", "true");
  });

  test("every section: controls are 16px and 44px, the page never scrolls, Back and Escape work", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    const sections = ["Appearance", "Editor", "Files", "Run & Debug", "Diagnostics", "Security", "General"];
    const drawer = await openSettingsSection(page, mobile, "Appearance");
    for (const name of sections) {
      if (name !== "Appearance") await goToSection(drawer, mobile, name, true);
      if (name === "General") await drawer.getByRole("button", { name: "Reset all settings" }).click();
      const report = await drawer.evaluate((root) => {
        const bad: string[] = [];
        for (const el of root.querySelectorAll<HTMLElement>("button, input, select, textarea, [role=switch], [role=tab]")) {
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
      expect(report.bad, name).toEqual([]);
      expect(report.pageOverflow, name).toBeLessThanOrEqual(0);
    }
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  });
});

/** Switches section: a tab on wide screens; on phones Back to the list first (when inside a section), then the list item. */
async function goToSection(dialog: Locator, mobile: boolean, name: string, fromDetail = false) {
  if (mobile) {
    if (fromDetail) await dialog.getByRole("button", { name: "Back" }).click();
    await dialog.getByRole("button", { name, exact: true }).click();
  } else {
    await dialog.getByRole("tab", { name, exact: true }).click();
  }
}
