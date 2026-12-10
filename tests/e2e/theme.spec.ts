import { expect, test } from "@playwright/test";
import { openSettingsSection } from "./helpers";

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

const BG = { "dark-graphite": "#1b1d21", light: "#ffffff", "high-contrast": "#000000" } as const;
const isMobile = (projectName: string) => projectName.startsWith("mobile-");

test("the picker switches themes live, persists across reload, and Match system follows prefers-color-scheme", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  const dialog = await openSettingsSection(page, isMobile(testInfo.project.name), "Appearance");
  const html = page.locator("html");
  // The production CSS minifier may shorten #ffffff to #fff, so compare expanded hex.
  const bg = () =>
    page.evaluate(() => {
      const v = getComputedStyle(document.documentElement).getPropertyValue("--color-bg").trim();
      return /^#[0-9a-f]{3}$/i.test(v) ? "#" + [...v.slice(1)].map((c) => c + c).join("") : v;
    });
  const shot = async (name: string) => {
    await page.screenshot({ path: testInfo.outputPath(`${name}-${testInfo.project.name}.png`) });
  };

  for (const [id, label] of [["light", "Light"], ["high-contrast", "High Contrast"], ["dark-graphite", "Dark Graphite"]] as const) {
    await dialog.getByRole("radio", { name: new RegExp(`^${label}`) }).click();
    await expect(html).toHaveAttribute("data-theme", id);
    expect(await bg()).toBe(BG[id]);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", BG[id]);
    expect(await page.evaluate(() => localStorage.getItem("jspro.theme.v1"))).toBe(id);
    await shot(id);
  }

  await dialog.getByRole("radio", { name: /^Light/ }).click();
  await page.waitForTimeout(600); // settings persistence is debounced (~300ms)
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  expect(await bg()).toBe("#ffffff");

  const dialog2 = await openSettingsSection(page, isMobile(testInfo.project.name), "Appearance");
  await expect(dialog2.getByRole("radio", { name: /^Light/ })).toBeChecked();
  await dialog2.getByRole("radio", { name: /Match system/ }).click();
  await expect(html).toHaveAttribute("data-theme", "dark-graphite");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(600);
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark-graphite");
});

test("the boot script applies a mirrored light or high-contrast theme before app JS", async ({ page }) => {
  for (const id of ["light", "high-contrast"] as const) {
    await page.addInitScript((value) => localStorage.setItem("jspro.theme.v1", value), id);
    await page.route("**/*.js", (route) => route.abort());
    await page.goto("./");
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", BG[id]);
    await page.unrouteAll();
  }
});
