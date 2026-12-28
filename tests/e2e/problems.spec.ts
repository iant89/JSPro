import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

test("a problem appears in the Problems tab, and tapping it opens and highlights the range", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.type("const answer: number = 'not a number';");

  // The first analysis downloads the compiler (several MB), so allow it time.
  const problemsTab = page.getByRole("tab", { name: /^Problems/ });
  await expect(problemsTab.getByRole("img", { name: /Problems: \d+ errors?/ })).toBeVisible({ timeout: 90_000 });
  // Leave the editor first: on phones the Quick-Symbol toolbar disappears on blur, which would shift the dock mid-tap.
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await problemsTab.click();

  const problem = page.getByRole("button", { name: /error: Type 'string' is not assignable to type 'number'/ });
  await expect(problem).toBeVisible();
  const box = await problem.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);

  // The cursor is at the end of the line; tapping the problem moves it to the range.
  await problem.click();

  await expect(page.locator(".cm-problem-focus")).toHaveText("answer");
  await expect(page.locator(".cm-problem-tooltip")).toContainText("not assignable");

  // A tooltip also opens by tapping the underlined text, and closes with its Close button.
  await page.locator(".cm-problem-tooltip-close").click();
  await expect(page.locator(".cm-problem-tooltip")).toHaveCount(0);
  await page.locator(".cm-problem-error").first().click();
  await expect(page.locator(".cm-problem-tooltip")).toContainText("not assignable");
});

test("a problem line has a gutter marker, and tapping it opens the tooltip", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.type("const answer: number = 'not a number';");

  const marker = page.locator(".cm-problem-gutter .cm-problem-marker-error");
  await expect(marker).toBeVisible({ timeout: 90_000 });
  await marker.click();
  await expect(page.locator(".cm-problem-tooltip")).toContainText("not assignable");
});
