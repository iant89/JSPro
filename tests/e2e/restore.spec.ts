import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

// CodeMirror treats iPhone as a Mac, so its "Mod" key is Meta there and Control elsewhere.
const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");

test("a reload restores autosaved edits, the open tabs and the active file", async ({ page }, testInfo) => {
  const m = mod(testInfo.project.name);
  await page.goto("./");
  await openFile(page, "main.ts");
  await openFile(page, "styles.css");
  await page.getByRole("tab", { name: /^main\.ts/ }).click();

  await page.locator(".cm-content").click();
  await page.keyboard.press(`${m}+End`);
  await page.keyboard.type("// survives reload");
  // Autosave fires after the pause (default 800 ms): the tab loses its "(unsaved)" mark by itself.
  await expect(page.getByRole("tab", { name: /^main\.ts \(unsaved\)$/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible({ timeout: 10_000 });

  await page.getByRole("tab", { name: "styles.css", exact: true }).click();
  // Give the debounced session write time to land.
  await page.waitForTimeout(1200);

  await page.reload();

  await expect(page.getByRole("tab", { name: "main.ts", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "styles.css", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "styles.css", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".cm-content")).toContainText("font-family");

  await page.getByRole("tab", { name: "main.ts", exact: true }).click();
  await expect(page.locator(".cm-content")).toContainText("// survives reload");
});

test("with autosave off, edits are not saved by the timer", async ({ page }) => {
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("jspro");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("settings", "readwrite");
          const store = tx.objectStore("settings");
          const get = store.get("app");
          get.onsuccess = () => {
            store.put({ ...(get.result ?? {}), autosaveEnabled: false }, "app");
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  // The tab is restored when the session was written before the reload; otherwise open it.
  // Restore can land a moment after the first paint, so wait for the tab itself (auto-waiting) before
  // deciding to open the file. A non-waiting count() check here raced the restore on WebKit.
  const mainTab = page.getByRole("tab", { name: "main.ts", exact: true });
  const restored = await mainTab.waitFor({ state: "visible", timeout: 3_000 }).then(
    () => true,
    () => false,
  );
  if (!restored) await openFile(page, "main.ts");
  await expect(mainTab).toBeVisible();
  await page.locator(".cm-content").click();
  await page.keyboard.type("x");
  await page.waitForTimeout(2000);
  await expect(page.getByRole("tab", { name: /^main\.ts \(unsaved\)$/ })).toBeVisible();
});
