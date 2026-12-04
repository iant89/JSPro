import { expect, type Page } from "@playwright/test";

/** Opens a project file as a tab: from the empty-state list if nothing is open, else via the tab strip's Open file button. */
export async function openFile(page: Page, name: string): Promise<void> {
  const empty = page.getByRole("list", { name: "Files", exact: true }).getByRole("button", { name, exact: true });
  if (await empty.isVisible()) {
    await empty.click();
  } else {
    await page.getByRole("button", { name: "Open file", exact: true }).click();
    await page.getByRole("list", { name: "Files to open" }).getByRole("button", { name, exact: true }).click();
  }
  await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
}
