import { expect, test } from "@playwright/test";
import { openFile, openSettingsSection } from "./helpers";

const isMobile = (project: string) => project.startsWith("mobile");

test("a Statements row works from the keyboard, shows a focus ring, and the target line is not hidden by the dock", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.insertText(Array.from({ length: 40 }, (_, i) => `const v${i} = ${i};`).join("\n"));
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await page.getByRole("tab", { name: /^Statements/ }).click();
  const list = page.getByRole("list", { name: "Statements" });
  // The first analysis downloads the compiler (several MB), so allow it time.
  await expect(list.getByRole("button")).toHaveCount(40, { timeout: 90_000 });

  const row = list.getByRole("button", { name: /^Variable, 30:1/ });
  await row.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(row).toBeFocused();
  expect(await row.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");

  await page.keyboard.press("Enter");
  const highlight = page.locator(".cm-statement-active");
  await expect(highlight).toHaveText("const v29 = 29;");
  // Revealing never focuses the editor, so no on-screen keyboard appears.
  await expect(page.locator(".cm-content:focus")).toHaveCount(0);

  await page.waitForTimeout(300);
  const dock = (await page.getByRole("region", { name: "Bottom dock" }).boundingBox())!;
  const line = (await highlight.boundingBox())!;
  expect(line.y).toBeGreaterThanOrEqual(0);
  expect(line.y + line.height).toBeLessThanOrEqual(dock.y + 1);
  if (isMobile(testInfo.project.name)) {
    const viewport = page.viewportSize()!;
    expect(dock.height).toBeLessThanOrEqual(viewport.height / 2 + 1);
  }
});

test("Settings choice groups take arrow keys", async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo.project.name);
  await page.goto("./");
  await openFile(page, "main.ts");
  const dialog = await openSettingsSection(page, mobile, "Editor");
  const group = dialog.getByRole("radiogroup", { name: "Quick-Symbol Toolbar" });
  const radios = group.getByRole("radio");
  const checked = group.getByRole("radio", { checked: true });
  await checked.focus();
  const before = await checked.textContent();
  await page.keyboard.press("ArrowRight");
  await expect(group.getByRole("radio", { checked: true })).not.toHaveText(before ?? "");
  await expect(group.getByRole("radio", { checked: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(radios.first()).toBeChecked();
  await expect(radios.first()).toBeFocused();
});
