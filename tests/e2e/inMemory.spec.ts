import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

// Simulates private mode / blocked storage: touching indexedDB throws, as Safari and Firefox do.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
  });
  await page.goto("./");
});

test("runs in a labelled in-memory mode with the starter project and no error toasts", async ({ page }) => {
  const banner = page.getByTestId("storage-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("won't be saved");
  const exportButton = banner.getByRole("button", { name: "Export Project (ZIP)" });
  const box = await exportButton.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);

  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.type("// typed in memory mode ");
  await expect(page.locator(".cm-content")).toContainText("typed in memory mode");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(banner).toBeVisible(); // stays for the whole session
});

test("the banner's export button downloads the project ZIP", async ({ page }) => {
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByTestId("storage-banner").getByRole("button", { name: "Export Project (ZIP)" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
});

test("a reload starts over, and says so again", async ({ page }) => {
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.type("// lost on reload ");
  page.once("dialog", (d) => void d.accept()); // the beforeunload guard
  await page.reload();
  await expect(page.getByTestId("storage-banner")).toBeVisible();
  await openFile(page, "main.ts");
  await expect(page.locator(".cm-content")).not.toContainText("lost on reload");
});
