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

/**
 * Opens Application Settings from the menu and shows `section` (wide: its tab; phone: its list item, which
 * leads to the detail view). Returns the Settings dialog.
 */
export async function openSettingsSection(page: Page, mobile: boolean, section: string) {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Application Settings/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Application Settings/ }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole(mobile ? "button" : "tab", { name: section, exact: true }).click();
  return dialog;
}
