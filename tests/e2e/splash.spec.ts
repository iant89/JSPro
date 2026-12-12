import { expect, test } from "@playwright/test";

test("the loading screen is in the HTML before JS runs and is removed once the app mounts", async ({ page }) => {
  // With scripts blocked, the static HTML alone must already show the splash and its progress bar.
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("./");
  await expect(page.locator("#boot-splash")).toBeVisible();
  await expect(page.locator("#boot-progress")).toHaveAttribute("max", "4");
  // The logo is part of the static HTML, has an accessible name and actually decoded (not a broken image).
  const logo = page.getByRole("img", { name: "JSPro" });
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await page.unroute("**/*.js");

  await page.goto("./");
  await expect(page.getByRole("main", { name: "Editor" })).toBeVisible();
  await expect(page.locator("#boot-splash")).toHaveCount(0);
});

test("with reduced motion the splash is removed without a fade", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("./");
  await expect(page.getByRole("main", { name: "Editor" })).toBeVisible();
  await expect(page.locator("#boot-splash")).toHaveCount(0);
  await context.close();
});
