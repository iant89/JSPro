import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

test("statements are listed from the AST, and tapping one selects and highlights it in the editor", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  // Two statements share the first line; the function spans three.
  await page.keyboard.type("export const a = 1; export const b = 2;");
  await page.keyboard.press("Enter");
  await page.keyboard.type("export function f() {");
  await page.keyboard.press("Enter");
  await page.keyboard.type("return a + b;");

  // The first analysis downloads the compiler (several MB), so allow it time.
  // Leave the editor first: on phones the Quick-Symbol toolbar disappears on blur, which would shift the dock mid-tap.
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await page.getByRole("tab", { name: /^Statements/ }).click();
  const list = page.getByRole("list", { name: "Statements" });
  await expect(list.getByRole("button")).toHaveCount(4, { timeout: 90_000 });

  const second = list.getByRole("button", { name: /^Variable, 1:21/ });
  const box = await second.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await second.click();
  await expect(page.locator(".cm-statement-active")).toHaveText("export const b = 2;");

  await page.getByRole("button", { name: "Last" }).click();
  await expect(page.locator(".cm-statement-active")).toHaveText("return a + b;");
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page.locator(".cm-statement-active").first()).toContainText("export function f() {");
  await page.getByRole("button", { name: "First" }).click();
  await expect(page.locator(".cm-statement-active")).toHaveText("export const a = 1;");
});
