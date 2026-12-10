import { expect, test } from "@playwright/test";

test("data-theme is set by the boot script before any app JS runs, only for known ids", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("jspro.theme.v1", "dark-graphite"));
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark-graphite");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#1b1d21");
});

test("an unknown mirrored theme id is ignored", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("jspro.theme.v1", "<img src=x>"));
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("./");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
});

test("ThemeService applies and mirrors the theme, and it survives a reload", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("main", { name: "Editor" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark-graphite");
  expect(await page.evaluate(() => localStorage.getItem("jspro.theme.v1"))).toBe("dark-graphite");
  const bg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-bg").trim());
  expect(bg).toBe("#1b1d21");
  await page.reload();
  await expect(page.getByRole("main", { name: "Editor" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark-graphite");
});
