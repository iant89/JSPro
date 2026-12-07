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

// The nav pane is sticky: it stays in view while the list scrolls, and the active row is never hidden under it.
test("the statement nav pane stays pinned and the active statement scrolls into view below it", async ({ page }, testInfo) => {
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  test.setTimeout(150_000);
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.insertText(Array.from({ length: 40 }, (_, i) => `const v${i} = ${i};`).join("\n"));
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await page.getByRole("tab", { name: /^Statements/ }).click();
  const list = page.getByRole("list", { name: "Statements" });
  await expect(list.getByRole("button")).toHaveCount(40, { timeout: 120_000 });
  const panel = page.getByRole("tabpanel");
  const last = page.getByRole("button", { name: "Last" });
  await last.click();
  await page.waitForTimeout(300);
  const pb = (await panel.boundingBox())!;
  const lb = (await last.boundingBox())!;
  const active = list.locator('[aria-current="true"]');
  const ab = (await active.boundingBox())!;
  expect(lb.y).toBeGreaterThanOrEqual(pb.y - 1);
  expect(lb.y + lb.height).toBeLessThanOrEqual(pb.y + pb.height + 1);
  expect(ab.y).toBeGreaterThanOrEqual(lb.y + lb.height - 1);
  expect(ab.y + ab.height).toBeLessThanOrEqual(pb.y + pb.height + 1);
  await expect(last).toBeInViewport();
  await page.getByRole("button", { name: "First" }).click();
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "First" })).toBeInViewport();
  const fb = (await list.locator('[aria-current="true"]').boundingBox())!;
  const nb = (await page.getByRole("button", { name: "First" }).boundingBox())!;
  expect(fb.y).toBeGreaterThanOrEqual(nb.y + nb.height - 1);
});
