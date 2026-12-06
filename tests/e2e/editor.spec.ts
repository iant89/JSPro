import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

// CodeMirror treats iPhone as a Mac, so its "Mod" key is Meta there and Control elsewhere.
const mod = (projectName: string) => (projectName === "mobile-iphone" ? "Meta" : "Control");

const content = (page: Page) => page.locator(".cm-content");
const scroller = (page: Page) => page.locator(".cm-scroller");
// An edited tab is named "<file> (unsaved)", so match with or without that suffix.
const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name: new RegExp(`^${name.replace(".", "\\.")}( \\(unsaved\\))?$`) });

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await openFile(page, "main.ts");
  await openFile(page, "styles.css");
  await tab(page, "main.ts").click();
  await expect(content(page)).toBeVisible();
});

test.describe("editor", () => {
  test("shows line numbers, folding and syntax highlighting", async ({ page }) => {
    await expect(page.locator(".cm-lineNumbers")).toBeVisible();
    // Touch devices hide the fold gutter (too small to tap) and use Fold at Cursor instead.
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    if (coarse) await expect(page.locator(".cm-foldGutter")).toHaveCount(0);
    else await expect(page.locator(".cm-foldGutter")).toBeVisible();
    await tab(page, "main.ts").click();
    // Highlighting wraps tokens in generated classes, so the text is split into several spans.
    await expect.poll(() => page.locator(".cm-line span").count()).toBeGreaterThan(3);
    await expect(content(page)).toContainText("Hello, JSPro!");
  });

  test("auto-closes brackets", async ({ page }, testInfo) => {
    const m = mod(testInfo.project.name);
    await content(page).click();
    await page.keyboard.press(`${m}+End`);
    await page.keyboard.type("(");
    await expect(page.locator(".cm-activeLine")).toContainText("()");
  });

  test("tab switch keeps content, cursor, scroll and undo history", async ({ page }, testInfo) => {
    const m = mod(testInfo.project.name);
    await content(page).click();
    // Make the file long enough to scroll, then let the undo group close before the next edit.
    await page.keyboard.press(`${m}+End`);
    await page.keyboard.insertText(Array.from({ length: 80 }, (_, i) => `// filler line ${i + 1}\n`).join(""));
    await page.waitForTimeout(700);
    await page.keyboard.press(`${m}+Home`);
    await page.keyboard.type("// edited ");
    await expect(page.locator(".cm-line").first()).toContainText("// edited // Welcome to JSPro");

    await scroller(page).evaluate((el) => {
      el.scrollTop = 800;
    });
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(700);
    const scrolled = await scroller(page).evaluate((el) => el.scrollTop);

    await tab(page, "styles.css").click();
    await expect(tab(page, "styles.css")).toHaveAttribute("aria-selected", "true");
    await expect(content(page)).toContainText("font-family");
    await expect(content(page)).not.toContainText("// edited");
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBe(0);

    await tab(page, "main.ts").click();
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(scrolled - 60);
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBeLessThan(scrolled + 60);

    // Undo history survived the round trip. (Cursor restoration is asserted in the
    // component test: a programmatic DOM focus lets the browser pick its own caret.)
    await scroller(page).evaluate((el) => {
      el.scrollTop = 0;
    });
    await content(page).click();
    await page.keyboard.press(`${m}+z`);
    await expect(page.locator(".cm-line").first()).toHaveText("// Welcome to JSPro");
  });

  test("find opens the search panel with touch-sized controls", async ({ page }, testInfo) => {
    const m = mod(testInfo.project.name);
    await content(page).click();
    await page.keyboard.press(`${m}+f`);
    const panel = page.locator(".cm-panel.cm-search");
    await expect(panel).toBeVisible();
    const metrics = await panel.evaluate((el) => {
      const input = el.querySelector<HTMLInputElement>("input[name=search]")!;
      const box = input.getBoundingClientRect();
      return { font: parseFloat(getComputedStyle(input).fontSize), height: box.height };
    });
    expect(metrics.font).toBeGreaterThanOrEqual(16);
    expect(metrics.height).toBeGreaterThanOrEqual(44);
  });

  test("mobile: editor surface computes to at least 16px and tabs are 44px tall", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "mobile floor");
    const size = await content(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
    const box = await tab(page, "main.ts").boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});

test.describe("edit commands", () => {
  test("Find is reachable by tap from the menu and finds text", async ({ page }, testInfo) => {
    if (isMobile(testInfo.project.name)) {
      await page.getByRole("button", { name: "More" }).click();
      await page.getByRole("button", { name: "Find", exact: true }).click();
    } else {
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await page.getByRole("menuitem", { name: /^Find(?! and)/ }).click();
    }
    const field = page.locator(".cm-panel.cm-search input[name=search]");
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await field.pressSequentially("Welcome");
    await expect(page.locator(".cm-searchMatch").first()).toBeVisible();
  });

  test("the editor context menu opens (right-click or long-press) and runs commands", async ({ page }, testInfo) => {
    if (isMobile(testInfo.project.name)) {
      // Synthesize a touch long-press: a pointerdown that is held, with no movement.
      await content(page).evaluate((el) => {
        const r = el.getBoundingClientRect();
        el.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerType: "touch",
            isPrimary: true,
            clientX: r.left + 20,
            clientY: r.top + 20,
          }),
        );
      });
    } else {
      await content(page).click({ button: "right" });
    }
    const menu = page.getByRole("menu", { name: "Editor" });
    await expect(menu).toBeVisible();
    for (const name of ["Cut", "Copy", "Paste", "Select All", "Undo", "Find(?! and)", "Format Document"]) {
      const item = menu.getByRole("menuitem", { name: new RegExp(`^${name}`) });
      await expect(item).toBeVisible();
      expect((await item.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expect(menu.getByRole("menuitem", { name: /^Copy/ })).toBeDisabled();
    await menu.getByRole("menuitem", { name: /^Select All/ }).click();
    await expect(menu).toBeHidden();
    // Select All ran: the editor is focused and its selection covers the document (the native selection mirrors it).
    await expect(content(page)).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(10);
  });

  test("Undo works from the keyboard", async ({ page }, testInfo) => {
    const m = mod(testInfo.project.name);
    await content(page).click();
    await page.keyboard.type("zz");
    await page.keyboard.press(`${m}+z`);
    await expect(content(page)).not.toContainText("zz");
  });
});

test.describe("tabs and unsaved guard", () => {
  test("an edited tab shows *, closing it asks, Cancel keeps the edits, Don't save discards them", async ({ page }) => {
    await content(page).click();
    await page.keyboard.type("// unsaved ");
    await expect(page.getByRole("tab", { name: "main.ts (unsaved)", exact: true })).toContainText("*");

    await page.getByRole("button", { name: "Close main.ts", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "Unsaved changes" });
    await expect(dialog).toBeVisible();
    for (const button of await dialog.getByRole("button").all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(content(page)).toContainText("// unsaved");

    await page.getByRole("button", { name: "Close main.ts", exact: true }).click();
    await dialog.getByRole("button", { name: "Don't save" }).click();
    await expect(tab(page, "main.ts")).toHaveCount(0);
    await openFile(page, "main.ts");
    await expect(content(page)).not.toContainText("// unsaved");
  });

  test("Save writes the edit, which survives a reload", async ({ page }) => {
    await content(page).click();
    await page.keyboard.type("// persisted ");
    await page.getByRole("button", { name: "Close main.ts", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Save", exact: true }).click();
    await expect(tab(page, "main.ts")).toHaveCount(0);
    // The open-tabs session is written shortly after the close; wait for it so the reload sees it.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<number>((resolve, reject) => {
              const open = indexedDB.open("jspro");
              open.onerror = () => reject(open.error);
              open.onsuccess = () => {
                const get = open.result.transaction("settings").objectStore("settings").get("session");
                get.onsuccess = () => {
                  open.result.close();
                  resolve((get.result?.openFileIds ?? []).length);
                };
                get.onerror = () => reject(get.error);
              };
            }),
        ),
      )
      .toBe(1);
    await page.reload();
    // Restore reopens only the tab that was still open; the closed one stays closed.
    await expect(tab(page, "styles.css")).toBeVisible();
    await expect(tab(page, "main.ts")).toHaveCount(0);
    await openFile(page, "main.ts");
    await expect(content(page)).toContainText("// persisted");
  });
});
