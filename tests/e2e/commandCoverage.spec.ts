import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

test("Open File lists project files, filters, and opens one (Mod+P on desktop, drawer on phone)", async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo.project.name);
  await page.goto("./");
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Open File/ }).click();
  } else {
    await page.keyboard.press("ControlOrMeta+p");
  }
  const dialog = page.getByRole("dialog", { name: "Open File" });
  await expect(dialog).toBeVisible();
  const filter = dialog.getByRole("combobox", { name: "Filter files" });
  await expect(filter).toBeFocused();
  const fontSize = await filter.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);
  await filter.fill("main");
  const option = dialog.getByRole("option", { name: /main\.ts/ });
  if (mobile) {
    const box = await option.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await option.click();
  } else {
    await page.keyboard.press("Enter");
  }
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible();
});

test("Help > Keyboard Shortcuts lists the registry's shortcuts (F1 on desktop, drawer on phone)", async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo.project.name);
  await page.goto("./");
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Keyboard Shortcuts/ }).click();
  } else {
    await page.keyboard.press("F1");
  }
  const dialog = page.getByRole("dialog", { name: "Keyboard Shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Debug" })).toContainText("Step Over");
  await expect(dialog.getByRole("region", { name: "File" })).toContainText("Open File");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("Analyze shortcut works with the editor focused and does not touch the text (no CodeMirror clash)", async ({ page }, testInfo) => {
  test.skip(isMobile(testInfo.project.name), "keyboard shortcut; phones use the menu");
  test.setTimeout(120_000);
  await page.goto("./");
  await openFile(page, "main.ts");
  const content = page.locator(".cm-content");
  await content.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("const answer: number = 'not a number';");
  // Wait for the automatic analysis to finish (Analyze is disabled while one runs).
  await expect(page.getByRole("tab", { name: /^Problems/ }).getByRole("img", { name: /Problems: \d+ errors?/ })).toBeVisible({ timeout: 90_000 });
  const before = await content.innerText();
  await page.getByRole("tab", { name: /^Console/ }).click();
  await content.click();
  await page.keyboard.press("ControlOrMeta+Alt+Shift+A");
  // Analyze reveals the Problems tab; the compiler download makes the first run slow.
  await expect(page.getByRole("tab", { name: /^Problems/ })).toHaveAttribute("aria-selected", "true");
  expect(await content.innerText()).toBe(before);
  expect(before).not.toContain("/*");
});
