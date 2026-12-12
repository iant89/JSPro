import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

/**
 * Keyboard Tab order. The one close button sits right after the tab strip, and the one ⋯ button right after the
 * tree, so Tab reaches each control in DOM (visual) order. These checks guard against CSS `order` reintroducing
 * a visual-only sequence.
 */
async function openExplorer(page: Page, mobile: boolean): Promise<void> {
  if (mobile) await page.getByRole("button", { name: "Toggle Explorer" }).click();
  else if (!(await page.getByRole("button", { name: /Switch project/ }).isVisible())) {
    await page.getByRole("button", { name: "Toggle Explorer" }).click();
  }
}

test.describe("Tab order follows the DOM", () => {
  test("the close button for the active tab follows the tab strip", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    await openFile(page, "main.ts");

    const followsStrip = await page.getByRole("tablist", { name: "Open files" }).evaluate((list) => {
      const next = list.parentElement?.nextElementSibling ?? null;
      return next?.tagName === "BUTTON" ? next.getAttribute("aria-label") : null;
    });
    expect(followsStrip).toBe("Close main.ts");

    // Keyboard: from the selected tab, one Tab press lands on the close button.
    await page.getByRole("tab", { name: "main.ts", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Close main.ts", exact: true })).toBeFocused();
  });

  test("the ⋯ button for the selected row follows the tree", async ({ page }, testInfo) => {
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    await openExplorer(page, testInfo.project.name.startsWith("mobile-"));
    const tree = page.getByRole("tree", { name: "Project files" });
    await expect(tree).toBeVisible();

    const last = tree.getByRole("treeitem").last();
    const name = (await last.textContent())?.trim() ?? "";
    await last.click();
    const more = page.getByRole("button", { name: `Actions for ${name}`, exact: true });
    await expect(more).toBeVisible();

    const followsTree = await tree.evaluate((root) => root.nextElementSibling?.getAttribute("aria-label") ?? null);
    expect(followsTree).toBe(`Actions for ${name}`);

    await last.focus();
    await page.keyboard.press("Tab");
    await expect(more).toBeFocused();
  });

  test("the ⋯ button sits beside the selected row on screen, not beside the last row", async ({ page }, testInfo) => {
    const mobile = testInfo.project.name.startsWith("mobile-");
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    await openExplorer(page, mobile);
    const tree = page.getByRole("tree", { name: "Project files" });
    await expect(tree).toBeVisible();
    expect(await tree.getByRole("treeitem").count()).toBeGreaterThan(1);

    const first = tree.getByRole("treeitem").first();
    const name = (await first.textContent())?.trim() ?? "";
    await first.click();
    // On phones, opening a file closes the drawer; reopen it to see the selection.
    if (!(await tree.isVisible())) await openExplorer(page, mobile);
    const more = page.getByRole("button", { name: `Actions for ${name}`, exact: true });
    await expect(more).toBeVisible();

    const row = (await first.boundingBox())!;
    const box = (await more.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - (row.y + row.height / 2))).toBeLessThan(2);
    expect(box.x).toBeGreaterThan(row.x);
    expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width + 1);
  });
});
