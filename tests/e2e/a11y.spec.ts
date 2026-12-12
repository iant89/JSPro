import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockGitHubForPush, openFile, openSettingsSection } from "./helpers";

/**
 * P7-06: axe on every surface, in every theme, on every profile. Serious and critical violations fail the test;
 * minor/moderate ones are reported in the test output only.
 */
const isMobile = (projectName: string) => projectName.startsWith("mobile-");
const THEMES = [
  ["dark-graphite", "Dark Graphite"],
  ["light", "Light"],
  ["high-contrast", "High Contrast"],
] as const;

async function scan(page: Page, surface: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  // Allow-listed with a reason: the CodeMirror scroller scrolls horizontally on phones, and axe does not count its
  // contenteditable child (.cm-content, the real keyboard target; caret movement scrolls it) as focusable content.
  for (const v of results.violations) {
    if (v.id === "scrollable-region-focusable") v.nodes = v.nodes.filter((n) => !n.target.join(" ").includes(".cm-scroller"));
  }
  const blocking = results.violations.filter((v) => (v.impact === "serious" || v.impact === "critical") && v.nodes.length > 0);
  const summary = blocking.map((v) => `${v.id} (${v.impact}): ${v.help}\n` + v.nodes.slice(0, 5).map((n) => `    ${n.target.join(" ")}\n      ${n.failureSummary?.split("\n").slice(1).join(" ")}`).join("\n"));
  expect.soft(summary, `axe serious/critical violations on "${surface}"`).toEqual([]);
}

/** Runs a menu command: desktop via the menu bar, phone via the More drawer. */
async function menuCommand(page: Page, mobile: boolean, menu: string, item: RegExp): Promise<void> {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    const direct = drawer.getByRole("button", { name: item });
    if (!(await direct.first().isVisible())) await drawer.getByRole("button", { name: menu, exact: true }).click();
    await drawer.getByRole("button", { name: item }).first().click();
  } else {
    await page.getByRole("menuitem", { name: menu, exact: true }).click();
    await page.getByRole("menuitem", { name: item }).first().click();
  }
}

async function prepare(page: Page, mobile: boolean, themeId: string, themeLabel: string): Promise<void> {
  await page.goto("./");
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  const picker = await openSettingsSection(page, mobile, "Appearance");
  await picker.getByRole("radio", { name: new RegExp(`^${themeLabel}`) }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", themeId);
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
}

for (const [themeId, themeLabel] of THEMES) {
  test.describe(`axe: ${themeLabel}`, () => {
    test("workspace, dock, explorer and preview", async ({ page }, testInfo) => {
      test.setTimeout(150_000);
      const mobile = isMobile(testInfo.project.name);
      await prepare(page, mobile, themeId, themeLabel);
      await scan(page, "empty workspace");
      await openFile(page, "main.ts");
      await expect(page.locator(".cm-content")).toBeVisible();
      await scan(page, "editor with a file open");
      for (const tab of ["Console", "Problems", "Statements", "Debugger", "Timeline"]) {
        await page.getByRole("tab", { name: tab, exact: true }).click();
        await expect(page.getByRole("tabpanel")).toBeVisible();
        await scan(page, `dock: ${tab}`);
      }
      if (mobile) {
        await page.getByRole("button", { name: "Toggle Explorer" }).click();
        await expect(page.getByRole("dialog", { name: "Explorer" })).toBeVisible();
        await scan(page, "explorer");
        await page.getByRole("dialog", { name: "Explorer" }).getByRole("button", { name: "Close Explorer" }).click();
        await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
        await expect(page.getByRole("dialog", { name: "Preview" })).toBeVisible();
        await scan(page, "preview");
      } else {
        await page.getByRole("button", { name: "Toggle Explorer" }).click();
        await scan(page, "explorer toggled");
        await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
        await scan(page, "preview toggled");
      }
    });

    test("menus and the More drawer", async ({ page }, testInfo) => {
      test.setTimeout(150_000);
      const mobile = isMobile(testInfo.project.name);
      await prepare(page, mobile, themeId, themeLabel);
      if (mobile) {
        await page.getByRole("button", { name: "More" }).click();
        await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
        await scan(page, "More drawer");
        return;
      }
      for (const menu of ["File", "Edit", "View", "Run", "Help"]) {
        const trigger = page.getByRole("menuitem", { name: menu, exact: true });
        if (!(await trigger.count())) continue;
        await trigger.click();
        await expect(page.getByRole("menu").first()).toBeVisible();
        await scan(page, `menu: ${menu}`);
        await page.keyboard.press("Escape");
      }
    });

    test("dialogs", async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      const mobile = isMobile(testInfo.project.name);
      await prepare(page, mobile, themeId, themeLabel);
      for (const [menu, item, name] of [
        ["File", /Open File/, "Open File"],
        ["Help", /Keyboard Shortcuts/, "Keyboard Shortcuts"],
        ["Help", /About JSPro/, /About/],
      ] as const) {
        await menuCommand(page, mobile, menu, item);
        await expect(page.getByRole("dialog", { name })).toBeVisible();
        // About lazy-loads its changelog; scan the loaded state, not the loading note.
        if (name instanceof RegExp) await expect(page.getByRole("region", { name: "Changelog" })).toBeVisible();
        await scan(page, `${String(name)} dialog`);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog", { name })).toBeHidden();
      }
      await menuCommand(page, mobile, "File", /GitHub/);
      await expect(page.getByRole("dialog", { name: /GitHub/ })).toBeVisible();
      await scan(page, "GitHub import dialog");
      await page.keyboard.press("Escape");
      if (mobile) await page.getByRole("button", { name: "Toggle Explorer" }).click();
      else if (!(await page.getByRole("button", { name: /Switch project/ }).isVisible())) await page.getByRole("button", { name: "Toggle Explorer" }).click();
      await page.getByRole("button", { name: /Switch project/ }).click();
      await expect(page.getByRole("dialog", { name: "Projects" })).toBeVisible();
      await scan(page, "Projects switcher");
      await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: "New Project…" }).click();
      await expect(page.getByRole("dialog", { name: "New Project" })).toBeVisible();
      await scan(page, "New Project dialog");
      await page.keyboard.press("Escape");
      if (await page.getByRole("dialog", { name: "Projects" }).isVisible()) await page.keyboard.press("Escape");
    });

    test("Settings sections and Userscript Editor", async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      const mobile = isMobile(testInfo.project.name);
      await prepare(page, mobile, themeId, themeLabel);
      for (const section of ["Appearance", "Editor", "Files", "Run & Debug", "Diagnostics", "Security", "General"]) {
        const dialog = await openSettingsSection(page, mobile, section);
        await scan(page, `Settings: ${section}`);
        await page.keyboard.press("Escape");
        if (await dialog.isVisible()) await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
      if (!mobile) {
        await openFile(page, "main.ts");
        await page.getByRole("button", { name: "Userscript Editor" }).click();
        await expect(page.getByRole("dialog", { name: /userscript/i })).toBeVisible();
        await scan(page, "Userscript Editor");
      }
    });
  });
}

test.describe("axe: Phase 6C surfaces", () => {
  test("credential vault", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const mobile = isMobile(testInfo.project.name);
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    const settings = await openSettingsSection(page, mobile, "Security");
    await settings.getByRole("button", { name: "Create a credential vault" }).click();
    await expect(settings.getByLabel("New vault password")).toBeVisible();
    await scan(page, "Vault: create form");
    const password = "correct horse battery staple";
    await settings.getByLabel("New vault password").fill(password);
    await settings.getByLabel("Confirm password").fill(password);
    await settings.getByRole("checkbox").check();
    await settings.getByRole("button", { name: "Create vault" }).click();
    await expect(settings.getByRole("button", { name: "Lock now" })).toBeVisible({ timeout: 30_000 });
    await scan(page, "Vault: unlocked manage view");
    await settings.getByRole("button", { name: "Lock now" }).click();
    await expect(settings.getByText("The vault is locked.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await page.getByRole("button", { name: "Credential vault locked. Unlock" }).click();
    await expect(page.getByRole("dialog", { name: "Unlock credential vault" })).toBeVisible();
    await scan(page, "Vault: Unlock dialog");
  });

  test("Commit & Push", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const mobile = isMobile(testInfo.project.name);
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    await mockGitHubForPush(page);
    await menuCommand(page, mobile, "File", /Import from GitHub/);
    const imp = page.getByRole("dialog", { name: "Import from GitHub" });
    await imp.getByRole("textbox", { name: /Repository/ }).fill("octo/hello");
    await imp.getByRole("button", { name: "Load" }).click();
    await expect(imp.getByTestId("github-repo-summary")).toBeVisible();
    await imp.getByRole("button", { name: "Import" }).click();
    await expect(imp).toBeHidden();
    await menuCommand(page, mobile, "File", /Commit & Push/);
    const dialog = page.getByRole("dialog", { name: "Commit & Push" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("push-files")).toContainText("util.ts");
    await scan(page, "Commit & Push");
    await dialog.getByLabel("Paste token").fill("ghp_AUDITTOKEN1234567890");
    await dialog.getByRole("button", { name: "Check GitHub" }).click();
    await expect(dialog.getByText(/Commit to main/)).toBeVisible();
    await scan(page, "Commit & Push (token checked)");
  });
});

test.describe("keyboard and focus behavior", () => {
  test("dialogs trap Tab, close on Escape, and return focus to their opener", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const mobile = isMobile(testInfo.project.name);
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    for (const [menu, item, name] of [
      ["Help", /Keyboard Shortcuts/, "Keyboard Shortcuts"],
      ["Help", /About JSPro/, /About/],
      ["File", /Open File/, "Open File"],
    ] as const) {
      await menuCommand(page, mobile, menu, item);
      const dialog = page.getByRole("dialog", { name });
      await expect(dialog).toBeVisible();
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Tab");
        const inside = await dialog.evaluate((el) => el.contains(document.activeElement));
        expect(inside, `focus stayed inside "${String(name)}" after Tab ${i + 1}`).toBe(true);
      }
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Shift+Tab");
        const inside = await dialog.evaluate((el) => el.contains(document.activeElement));
        expect(inside, `focus stayed inside "${String(name)}" after Shift+Tab ${i + 1}`).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });

  test("a dialog opened with a shortcut returns focus to the control that had it", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "keyboard shortcut path; phones open dialogs from the drawer");
    await page.goto("./");
    const toggle = page.getByRole("button", { name: "Toggle Explorer" });
    await expect(toggle).toBeVisible();
    await toggle.focus();
    await page.keyboard.press("F1");
    const dialog = page.getByRole("dialog", { name: "Keyboard Shortcuts" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test("every button has an accessible name and the focus ring is visible", async ({ page }) => {
    await page.goto("./");
    await openFile(page, "main.ts");
    const unnamed = await page.evaluate(() =>
      Array.from(document.querySelectorAll("button, [role=button], [role=tab], [role=menuitem]"))
        .filter((el) => el.getClientRects().length > 0)
        .filter((el) => !(el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || (el.textContent ?? "").trim() || el.getAttribute("title")))
        .map((el) => el.outerHTML.slice(0, 120)),
    );
    expect(unnamed).toEqual([]);
    await page.getByRole("button", { name: "Run", exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const outline = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement!);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), shadow: cs.boxShadow };
    });
    expect(outline.style !== "none" && outline.width > 0 || outline.shadow !== "none").toBe(true);
  });

  test("toasts and run status are announced through live regions", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    await expect(page.getByRole("status").first()).toBeAttached();
    const live = await page.evaluate(() => document.querySelectorAll('[role="status"], [role="alert"], [aria-live]').length);
    expect(live).toBeGreaterThan(0);
  });
});
