import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

test("the Timeline tab records a problem, navigates to it, and clears behind a confirmation", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.type("const answer: number = 'not a number';");

  // The first analysis downloads the compiler (several MB), so allow it time.
  await expect(page.getByRole("tab", { name: /^Problems/ }).getByRole("img", { name: /Problems: \d+ errors?/ })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await page.getByRole("tab", { name: "Timeline" }).click();

  await expect(page.getByText("Recording on")).toBeVisible();
  const row = page.getByRole("button", { name: /^Created: New error: Type 'string' is not assignable/ });
  await expect(row).toBeVisible({ timeout: 30_000 });
  expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  // Filters are 16px+ controls with 44px hit areas.
  const select = page.getByRole("combobox", { name: "Event" });
  expect(await select.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  expect((await select.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  // The analysis-completed row has no go-to.
  await expect(page.getByRole("group", { name: /^Analysis completed/ })).toBeVisible();

  await row.click();
  await expect(page.locator(".cm-problem-focus")).toHaveText("answer");

  await page.getByRole("button", { name: "Clear timeline" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Clear the timeline?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();

  await page.getByRole("button", { name: "Clear timeline" }).click();
  await page.getByRole("alertdialog", { name: "Clear the timeline?" }).getByRole("button", { name: "Clear" }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByText(/No events yet/)).toBeVisible();
});
