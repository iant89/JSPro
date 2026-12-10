import { expect, test } from "@playwright/test";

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
