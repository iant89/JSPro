import { expect, test } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

test("About dialog shows a scrollable, keyboard-reachable changelog", async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo.project.name);
  await page.goto("./");
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    const about = drawer.getByRole("button", { name: /About JSPro/ });
    if (!(await about.first().isVisible())) await drawer.getByRole("button", { name: "Help", exact: true }).click();
    await about.first().click();
  } else {
    await page.getByRole("menuitem", { name: "Help", exact: true }).click();
    await page.getByRole("menuitem", { name: /About JSPro/ }).click();
  }
  const dialog = page.getByRole("dialog", { name: /About/ });
  const region = dialog.getByRole("region", { name: "Changelog" });
  await expect(region).toBeVisible();
  // Newest first; the oldest entry is at the end.
  const titles = region.getByRole("heading", { level: 4 });
  expect(await titles.count()).toBeGreaterThan(50);
  await expect(titles.first()).not.toHaveText("Project foundation");
  // The dialog stays inside the viewport and the list scrolls inside it.
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && box.y >= 0 && box.y + box.height <= viewport.height).toBe(true);
  expect(await region.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // Keyboard: the region takes focus and End reaches the oldest entry.
  await region.focus();
  await page.keyboard.press("End");
  await expect(region.getByRole("heading", { name: "Project foundation" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
