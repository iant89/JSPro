import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

// Index 0 of each gutter column is a hidden spacer that reserves the width; line 1 is index 1.
const lineNumber = (page: Page, n: number) => page.locator(".cm-lineNumbers .cm-gutterElement").nth(n);
const marked = (page: Page) => page.locator(".cm-lineNumbers .cm-breakpoint-line");
const scroller = (page: Page) => page.locator(".cm-scroller");

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await openFile(page, "main.ts");
  await expect(page.locator(".cm-content")).toBeVisible();
});

test("desktop: clicking a line number toggles a breakpoint, which survives a reload", async ({ page }, testInfo) => {
  test.skip(isMobile(testInfo.project.name), "mouse path");
  await lineNumber(page, 2).click();
  await expect(marked(page)).toHaveCount(1);
  await expect(marked(page)).toHaveText("2");
  await expect(page.locator(".cm-breakpoint-gutter .cm-breakpoint-dot:visible")).toHaveCount(1);
  // Mouse never expands the gutter.
  await expect(scroller(page)).not.toHaveClass(/cm-bp-expanded/);

  await page.waitForTimeout(1200); // debounced writes (breakpoints 300 ms, session 150 ms)
  await page.reload();
  await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible();
  await expect(marked(page)).toHaveText("2");

  await lineNumber(page, 2).click();
  await expect(marked(page)).toHaveCount(0);
});

test("desktop: F9 and the Run menu toggle the cursor line", async ({ page }, testInfo) => {
  test.skip(isMobile(testInfo.project.name), "keyboard path");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("F9");
  await expect(marked(page)).toHaveText("2");
  await page.keyboard.press("F9");
  await expect(marked(page)).toHaveCount(0);

  await page.getByRole("menuitem", { name: "Run / Debug", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Toggle Breakpoint/ }).click();
  await expect(marked(page)).toHaveText("2");
});

test("mobile: tap expands the gutter, a line number then toggles, and a tap elsewhere collapses it", async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo.project.name), "touch path");
  const before = (await lineNumber(page, 1).boundingBox())!;

  await lineNumber(page, 2).tap();
  await expect(scroller(page)).toHaveClass(/cm-bp-expanded/);
  await expect(marked(page)).toHaveCount(0); // the expanding tap does not toggle
  const wide = (await lineNumber(page, 1).boundingBox())!;
  expect(wide.width).toBeGreaterThanOrEqual(44);
  expect(wide.width).toBeGreaterThan(before.width);

  await lineNumber(page, 2).tap();
  await expect(marked(page)).toHaveText("2");
  await expect(scroller(page)).toHaveClass(/cm-bp-expanded/);
  await lineNumber(page, 2).tap();
  await expect(marked(page)).toHaveCount(0);

  await page.locator(".cm-content").tap();
  await expect(scroller(page)).not.toHaveClass(/cm-bp-expanded/);
  expect((await lineNumber(page, 1).boundingBox())!.width).toBeLessThan(44);
});

test("mobile: a tap outside the editor collapses the gutter, and the breakpoint stays", async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo.project.name), "touch path");
  await lineNumber(page, 2).tap();
  await lineNumber(page, 3).tap();
  await expect(marked(page)).toHaveText("3");
  await page.getByRole("contentinfo", { name: "Status bar" }).tap();
  await expect(scroller(page)).not.toHaveClass(/cm-bp-expanded/);
  await expect(marked(page)).toHaveText("3");
});

test("mobile: dragging to scroll keeps the gutter expanded", async ({ page, browserName }, testInfo) => {
  test.skip(!isMobile(testInfo.project.name) || browserName !== "chromium", "needs CDP touch input");
  await lineNumber(page, 2).tap();
  await expect(scroller(page)).toHaveClass(/cm-bp-expanded/);
  const box = (await page.locator(".cm-content").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + 80;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ny?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: ny ?? y }] });
  await touch("touchStart");
  for (let i = 1; i <= 6; i++) await touch("touchMove", y - i * 15);
  await touch("touchEnd");
  await expect(scroller(page)).toHaveClass(/cm-bp-expanded/);
  await expect(marked(page)).toHaveCount(0);
});
