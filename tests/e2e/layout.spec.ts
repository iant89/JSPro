import { expect, test, type Page } from "@playwright/test";
import { openFile } from "./helpers";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function noDocumentScroll(page: Page) {
  const result = await page.evaluate(() => {
    window.scrollTo(0, 400);
    const de = document.documentElement;
    return {
      scrollY: window.scrollY,
      overflowY: de.scrollHeight - de.clientHeight,
      overflowX: de.scrollWidth - de.clientWidth,
    };
  });
  expect(result.scrollY).toBe(0);
  expect(result.overflowY).toBeLessThanOrEqual(0);
  expect(result.overflowX).toBeLessThanOrEqual(0);
}

test.describe("layout shell", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  });

  test("document does not scroll and fills the app height", async ({ page }) => {
    await noDocumentScroll(page);
    const fits = await page.evaluate(() => {
      const shell = document.querySelector<HTMLElement>("[data-layout]");
      return shell !== null && shell.getBoundingClientRect().bottom <= window.innerHeight + 1;
    });
    expect(fits).toBe(true);
  });

  test("shows the editor, honest placeholders and no fake controls", async ({ page }, testInfo) => {
    await openFile(page, "main.ts");
    await expect(page.getByRole("main", { name: "Editor" }).locator(".cm-content")).toBeVisible();
    // The Userscript Editor button is real since P6-02 (desktop TopBar only; mobile uses the menu drawer).
    await expect(page.getByRole("button", { name: "Userscript Editor", exact: true })).toHaveCount(testInfo.project.name.startsWith("mobile-") ? 0 : 1);
    // Run and Stop are real (P4-04): Stop has nothing to stop yet.
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeDisabled();
    await expect(page.getByText("Ready")).toBeVisible();
  });

  test("bottom dock collapses and expands, keeping the tab bar", async ({ page }) => {
    const tablist = page.getByRole("tablist", { name: "Bottom dock tabs" });
    await expect(tablist).toBeVisible();
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await page.getByRole("button", { name: "Collapse bottom dock" }).click();
    await expect(page.getByRole("tabpanel")).toHaveCount(0);
    await expect(tablist).toBeVisible();
    await page.getByRole("tab", { name: "Problems" }).click();
    await expect(page.getByRole("tab", { name: "Problems" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await page.getByRole("button", { name: "Collapse bottom dock" }).click();
    await page.getByRole("button", { name: "Expand bottom dock" }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
  });

  test("touch targets are at least 44x44 on mobile", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "44px floor is a mobile requirement");
    const small = await page.evaluate(() => {
      const els = document.querySelectorAll<HTMLElement>(
        'button, [role=tab], [role=separator], a, input, select, textarea',
      );
      const bad: string[] = [];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) {
          bad.push(`${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent ?? ""} ${r.width}x${r.height}`);
        }
      }
      return bad;
    });
    expect(small).toEqual([]);
  });

  test("mobile: explorer, preview and menu slide-overs open and close", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "slide-overs are the mobile layout");
    const explorer = page.getByRole("dialog", { name: "Explorer" });
    await page.getByRole("button", { name: "Toggle Explorer" }).click();
    await expect(explorer).toBeVisible();
    await expect(explorer.getByRole("button", { name: "New File" })).toBeVisible();
    await page.getByTestId("drawer-scrim").click({ position: { x: 360, y: 300 } });
    await expect(explorer).toHaveCount(0);

    await page.getByRole("button", { name: "Toggle Explorer" }).click();
    await expect(explorer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(explorer).toHaveCount(0);

    const preview = page.getByRole("dialog", { name: "Preview" });
    await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("button", { name: "Refresh preview" })).toBeVisible();
    await preview.getByRole("button", { name: "Close Preview" }).click();
    await expect(preview).toHaveCount(0);

    // The open drawer's scrim covers the top bar, so the menu opens from the idle shell.
    await page.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /About JSPro/ }).click();
    await expect(page.getByRole("dialog", { name: /About/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: /About/ })).toHaveCount(0);
    await page.getByRole("button", { name: "More" }).click();
    await noDocumentScroll(page);
    await page.getByRole("button", { name: "Close menu" }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  });

  test("desktop: dock drag-resize persists across reload", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "desktop pointer drag");
    const handle = page.getByRole("separator", { name: "Resize bottom dock" });
    const before = Number(await handle.getAttribute("aria-valuenow"));
    const box = await handle.boundingBox();
    if (box === null) throw new Error("no handle box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 80, { steps: 8 });
    await page.mouse.up();
    const after = Number(await handle.getAttribute("aria-valuenow"));
    expect(after).toBeGreaterThan(before + 40);
    // Persistence is debounced (~300ms).
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByRole("separator", { name: "Resize bottom dock" })).toHaveAttribute(
      "aria-valuenow",
      String(after),
    );
  });

  test("desktop: explorer toggles and menu opens", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "desktop menu bar");
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Toggle Explorer/ }).click();
    await expect(page.getByRole("complementary", { name: "Explorer sidebar" })).toBeVisible();
    await page.keyboard.press("Control+b");
    await expect(page.getByRole("complementary", { name: "Explorer sidebar" })).toHaveCount(0);
  });

  test("submenus: hover on desktop, tap with 44px targets on mobile", async ({ page }, testInfo) => {
    if (isMobile(testInfo.project.name)) {
      await page.getByRole("button", { name: "More" }).click();
      const trigger = page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Bottom Panel" });
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await trigger.click();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      const item = page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Show Problems" });
      const box = (await item.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await item.click();
      await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
    } else {
      await page.getByRole("menuitem", { name: "View" }).click();
      await page.getByRole("menuitem", { name: "Bottom Panel" }).hover();
      await page.getByRole("menuitem", { name: "Show Problems" }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
    }
  });
});

test.describe("bottom dock and the on-screen keyboard", () => {
  test("is hidden while the keyboard is up on phones and restored unchanged afterwards", async ({ page }, testInfo) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    await openFile(page, "main.ts");
    const dock = page.getByRole("region", { name: "Bottom dock" });
    const editor = page.getByRole("main", { name: "Editor" }).locator(".cm-content");
    await expect(dock).toBeVisible();
    await editor.focus();
    const heightBefore = (await dock.boundingBox())?.height ?? 0;
    const editorBefore = (await page.getByRole("main", { name: "Editor" }).boundingBox())?.height ?? 0;

    // Simulate the keyboard: the visual viewport shrinks well below the layout viewport.
    const setKeyboard = (px: number) =>
      page.evaluate((inset) => {
        const vv = window.visualViewport;
        if (vv === null) throw new Error("no visualViewport");
        Object.defineProperty(vv, "height", { configurable: true, get: () => window.innerHeight - inset });
        vv.dispatchEvent(new Event("resize"));
      }, px);

    await setKeyboard(300);
    if (isMobile(testInfo.project.name)) {
      await expect(dock).toBeHidden();
      // The app height shrank by 300px; the editor reclaims the dock's height on top of that.
      await expect.poll(async () => (await page.getByRole("main", { name: "Editor" }).boundingBox())?.height ?? 0).toBeGreaterThan(editorBefore - 300 + heightBefore - 2);
      await expect(editor).toBeFocused();
      await setKeyboard(0);
      await expect(dock).toBeVisible();
      expect((await dock.boundingBox())?.height).toBeCloseTo(heightBefore, 0);
    } else {
      await expect(dock).toBeVisible(); // desktop is never affected
      await setKeyboard(0);
    }
  });

  test("Run brings the dock back even when the tap keeps editor focus (iOS Safari buttons)", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "phone layout only");
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    await openFile(page, "main.ts");
    const dock = page.getByRole("region", { name: "Bottom dock" });
    const editor = page.getByRole("main", { name: "Editor" }).locator(".cm-content");
    await editor.focus();
    await page.evaluate(() => {
      // iOS Safari: tapping a button does not move focus. Emulate by cancelling mousedown's default.
      document.addEventListener("mousedown", (e) => e.preventDefault(), true);
      const vv = window.visualViewport;
      if (vv === null) throw new Error("no visualViewport");
      Object.defineProperty(vv, "height", { configurable: true, get: () => window.innerHeight - 300 });
      vv.dispatchEvent(new Event("resize"));
    });
    await expect(dock).toBeHidden();
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(dock).toBeVisible();
  });
});
