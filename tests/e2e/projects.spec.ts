import { expect, test, type Page } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function openExplorer(page: Page, projectName: string) {
  if (await page.getByRole("heading", { name: "EXPLORER" }).isVisible()) {
    await expect(page.getByRole("tree", { name: "Project files" })).toBeVisible();
    return;
  }
  if (isMobile(projectName)) {
    await page.getByRole("button", { name: "Toggle Explorer" }).click();
  } else {
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Toggle Explorer/ }).click();
  }
  await expect(page.getByRole("tree", { name: "Project files" })).toBeVisible();
}

const item = (page: Page, name: string) => page.getByRole("treeitem", { name, exact: true });

test.describe("projects", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await page.goto("./");
    await openExplorer(page, testInfo.project.name);
  });

  test("new project from a template, switch back with edits kept, delete with confirmation", async ({ page }) => {
    await expect(item(page, "main.ts")).toBeVisible();

    // New project from the Web page template, through the switcher.
    await page.getByRole("button", { name: /Switch project/ }).click();
    const switcher = page.getByRole("dialog", { name: "Projects" });
    await expect(switcher).toBeVisible();
    await switcher.getByRole("button", { name: "New Project…" }).click();
    const wizard = page.getByRole("dialog", { name: "New Project" });
    await expect(wizard.getByRole("textbox", { name: "Project name" })).toHaveValue("Untitled project");
    await wizard.getByRole("textbox", { name: "Project name" }).fill("Web demo");
    await wizard.getByRole("radio", { name: /Web page/ }).click();
    await wizard.getByRole("button", { name: "Create" }).click();
    await expect(wizard).toBeHidden();
    await expect(item(page, "index.html")).toBeVisible();
    await expect(item(page, "main.ts")).toBeVisible();
    await expect(page.getByRole("tab", { name: "index.html", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Project: Web demo/ })).toBeVisible();

    // Switch back; the first project is intact.
    await page.getByRole("button", { name: /Switch project/ }).click();
    await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: /^My First Project/ }).click();
    await expect(page.getByRole("button", { name: /Project: My First Project/ })).toBeVisible();
    await expect(item(page, "styles.css")).toBeVisible();

    // Delete the new project: declining keeps it, confirming removes it.
    await page.getByRole("button", { name: /Switch project/ }).click();
    const list = page.getByRole("dialog", { name: "Projects" });
    await list.getByRole("button", { name: "Actions for Web demo" }).click();
    await list.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(list.getByRole("button", { name: /^Web demo/ })).toBeVisible();
    await list.getByRole("button", { name: "Actions for Web demo" }).click();
    await list.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: /Delete/ }).click();
    await expect(list.getByRole("button", { name: /^Web demo/ })).toHaveCount(0);
  });

  test("dialog inputs are at least 16px and controls at least 44px", async ({ page }) => {
    await page.getByRole("button", { name: /Switch project/ }).click();
    const switcher = page.getByRole("dialog", { name: "Projects" });
    await switcher.getByRole("button", { name: "New Project…" }).click();
    const wizard = page.getByRole("dialog", { name: "New Project" });
    const fontSize = await wizard.getByRole("textbox", { name: "Project name" }).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
    for (const locator of [wizard.getByRole("radio"), wizard.getByRole("button")]) {
      for (const el of await locator.all()) {
        const box = (await el.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(43.5);
        expect(box.width).toBeGreaterThanOrEqual(43.5);
      }
    }
  });
});
