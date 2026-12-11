import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openFile, openSettingsSection } from "./helpers";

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
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]).analyze();
  const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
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

for (const [themeId, themeLabel] of THEMES) {
  test(`axe: every surface in ${themeLabel}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const mobile = isMobile(testInfo.project.name);
    await page.goto("./");
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    const picker = await openSettingsSection(page, mobile, "Appearance");
    await picker.getByRole("radio", { name: new RegExp(`^${themeLabel}`) }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", themeId);
    await page.keyboard.press("Escape");
    if (await picker.isVisible()) await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
    await scan(page, "empty workspace");

    await openFile(page, "main.ts");
    await expect(page.locator(".cm-content")).toBeVisible();
    await scan(page, "editor with a file open");

    // Dock tabs.
    for (const tab of ["Console", "Problems", "Statements", "Debugger", "Timeline"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await expect(page.getByRole("tabpanel")).toBeVisible();
      await scan(page, `dock: ${tab}`);
    }

    // Explorer and Preview.
    if (mobile) {
      await page.getByRole("button", { name: "Toggle Explorer" }).click();
      await expect(page.getByRole("dialog", { name: "Explorer" })).toBeVisible();
      await scan(page, "explorer");
      await page.getByRole("button", { name: "Toggle Explorer" }).click();
      await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
      await expect(page.getByRole("dialog", { name: "Preview" })).toBeVisible();
      await scan(page, "preview");
      await page.getByRole("dialog", { name: "Preview" }).getByRole("button", { name: "Close Preview" }).click();
    } else {
      await page.getByRole("button", { name: "Toggle Explorer" }).click();
      await scan(page, "explorer toggled");
      await page.getByRole("button", { name: "Toggle Explorer" }).click();
      await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
      await scan(page, "preview toggled");
      await page.getByRole("button", { name: "Toggle Preview Panel" }).click();
    }

    // Menus.
    if (mobile) {
      await page.getByRole("button", { name: "More" }).click();
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
      await scan(page, "More drawer");
      await page.getByRole("button", { name: "Close menu" }).click();
    } else {
      for (const menu of ["File", "Edit", "View", "Run", "Help"]) {
        const trigger = page.getByRole("menuitem", { name: menu, exact: true });
        if (!(await trigger.count())) continue;
        await trigger.click();
        await expect(page.getByRole("menu").first()).toBeVisible();
        await scan(page, `menu: ${menu}`);
        await page.keyboard.press("Escape");
      }
    }

    // Dialogs.
    await menuCommand(page, mobile, "File", /Open File/);
    await expect(page.getByRole("dialog", { name: "Open File" })).toBeVisible();
    await scan(page, "Open File dialog");
    await page.keyboard.press("Escape");

    await menuCommand(page, mobile, "Help", /Keyboard Shortcuts/);
    await expect(page.getByRole("dialog", { name: "Keyboard Shortcuts" })).toBeVisible();
    await scan(page, "Keyboard Shortcuts dialog");
    await page.keyboard.press("Escape");

    await menuCommand(page, mobile, "Help", /About JSPro/);
    await expect(page.getByRole("dialog", { name: /About/ })).toBeVisible();
    await scan(page, "About dialog");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: /Switch project/ }).click();
    await expect(page.getByRole("dialog", { name: "Projects" })).toBeVisible();
    await scan(page, "Projects switcher");
    await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: "New Project…" }).click();
    await expect(page.getByRole("dialog", { name: "New Project" })).toBeVisible();
    await scan(page, "New Project dialog");
    await page.keyboard.press("Escape");
    if (await page.getByRole("dialog", { name: "Projects" }).isVisible()) await page.keyboard.press("Escape");

    await menuCommand(page, mobile, "File", /Import from GitHub|GitHub/);
    await expect(page.getByRole("dialog", { name: /GitHub/ })).toBeVisible();
    await scan(page, "GitHub import dialog");
    await page.keyboard.press("Escape");

    // Settings: every section (new sidebar on wide screens, list + detail on phones).
    for (const section of ["Appearance", "Editor", "Files", "Run & Debug", "Diagnostics", "Security", "General"]) {
      const dialog = await openSettingsSection(page, mobile, section);
      await scan(page, `Settings: ${section}`);
      await page.keyboard.press("Escape");
      if (await dialog.isVisible()) await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }

    if (!mobile) {
      await page.getByRole("button", { name: "Userscript Editor" }).click();
      await expect(page.getByRole("dialog", { name: /Userscript/ })).toBeVisible();
      await scan(page, "Userscript Editor");
    }
  });
}
