import { expect, test } from "@playwright/test";

test("the loading screen is in the HTML before JS runs and is removed once the app mounts", async ({ page }) => {
  // With scripts blocked, the static HTML alone must already show the splash and its progress bar.
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("./");
  await expect(page.locator("#boot-splash")).toBeVisible();
  await expect(page.locator("#boot-progress")).toHaveAttribute("max", "4");
  await page.unroute("**/*.js");

  await page.goto("./");
  await expect(page.getByRole("main", { name: "Editor" })).toBeVisible();
  await expect(page.locator("#boot-splash")).toHaveCount(0);
});
