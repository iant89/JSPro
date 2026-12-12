import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("a warning can be hidden from its context menu, stays hidden after reload, and shown again", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.goto("./");
  // A .js file keeps the DOM null access a warning (in TypeScript it is an error).
  await createJsFile(page, testInfo.project.name.startsWith("mobile-"), 'document.getElementById("x").value;');

  const problemsTab = page.getByRole("tab", { name: /^Problems/ });
  await expect(problemsTab.getByRole("img", { name: /Problems: \d+ warnings?/ })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await problemsTab.click();

  const warning = page.getByRole("button", { name: /^warning: .*possibly 'null'/ });
  await expect(warning).toBeVisible();
  await warning.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Warning actions" });
  await expect(menu).toBeVisible();
  for (const item of await menu.getByRole("menuitem").all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const axe = await new AxeBuilder({ page }).include('[role="menu"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await menu.getByRole("menuitem", { name: "Hide this warning" }).click();

  await expect(warning).toHaveCount(0);
  await expect(problemsTab.getByRole("img", { name: "Problems: 1 warning" })).toBeVisible();
  const toggle = page.getByRole("button", { name: /^Show hidden \(1\)/ });
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await page.reload();
  await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  await page.getByRole("tab", { name: /^Problems/ }).click();
  await expect(page.getByRole("button", { name: /^Show hidden \(1\)/ })).toBeVisible({ timeout: 90_000 });

  await page.getByRole("button", { name: /^Show hidden \(1\)/ }).click();
  const hidden = page.getByRole("button", { name: /^hidden warning: / });
  await expect(hidden).toBeVisible();
  await hidden.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show this warning again" }).click();
  await expect(page.getByRole("button", { name: /^warning: .*possibly 'null'/ })).toBeVisible();
});

async function createJsFile(page: import("@playwright/test").Page, mobile: boolean, source: string): Promise<void> {
  if (!(await page.getByRole("heading", { name: "EXPLORER" }).isVisible())) {
    if (mobile) await page.getByRole("button", { name: "Toggle Explorer" }).click();
    else {
      await page.getByRole("menuitem", { name: "View" }).click();
      await page.getByRole("menuitem", { name: /Toggle Explorer/ }).click();
    }
  }
  await page.getByRole("button", { name: "New File" }).click();
  await page.getByRole("textbox", { name: "File name" }).fill("dom.js");
  await page.getByRole("textbox", { name: "File name" }).press("Enter");
  await expect(page.getByRole("tab", { name: "dom.js", exact: true })).toBeVisible();
  if (mobile) await page.keyboard.press("Escape");
  await page.locator(".cm-content").click();
  await page.keyboard.type(source);
}
