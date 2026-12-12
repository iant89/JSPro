import { expect, test, type Page } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function openExplorer(page: Page, projectName: string) {
  // Layout state persists across reloads, so the desktop sidebar may already be open. Check the
  // panel heading, which renders at once, not the tree, which waits for the project to load.
  // Wait for the app shell first, or a reload can look like "closed" before the sidebar renders.
  await expect(page.getByRole("main", { name: "Editor" })).toBeVisible();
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

/** The one ⋯ button acts on the selected row: select the row first if its ⋯ is not showing. */
async function openRowMenu(page: Page, name: string): Promise<void> {
  const more = page.getByRole("button", { name: `Actions for ${name}`, exact: true });
  if (!(await more.isVisible())) await item(page, name).click();
  await more.click();
}

test.describe("explorer file actions", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await page.goto("./");
    await openExplorer(page, testInfo.project.name);
  });

  test("create, rename and delete a file through ⋯ menus", async ({ page }) => {
    await expect(item(page, "main.ts")).toBeVisible();

    await page.getByRole("button", { name: "New File" }).click();
    await page.getByRole("textbox", { name: "File name" }).fill("util.ts");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(item(page, "util.ts")).toBeVisible();

    await openRowMenu(page, "util.ts");
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const rename = page.getByRole("textbox", { name: "New name" });
    await expect(rename).toHaveValue("util.ts");
    await rename.fill("helpers.ts");
    await rename.press("Enter");
    await expect(item(page, "helpers.ts")).toBeVisible();
    await expect(item(page, "util.ts")).toHaveCount(0);

    await openRowMenu(page, "helpers.ts");
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("Delete helpers.ts?");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(item(page, "helpers.ts")).toBeVisible();

    await openRowMenu(page, "helpers.ts");
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(item(page, "helpers.ts")).toHaveCount(0);
  });

  test("a folder holds new files and shows an error for duplicates", async ({ page }) => {
    await page.getByRole("button", { name: "New Folder" }).click();
    await page.getByRole("textbox", { name: "Folder name" }).fill("lib");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(item(page, "lib")).toBeVisible();

    await openRowMenu(page, "lib");
    await page.getByRole("menuitem", { name: "New File" }).click();
    const input = page.getByRole("textbox", { name: "File name" });
    await input.fill("a.js");
    await input.press("Enter");
    await expect(item(page, "a.js")).toBeVisible();

    await openRowMenu(page, "lib");
    await page.getByRole("menuitem", { name: "New File" }).click();
    await page.getByRole("textbox", { name: "File name" }).fill("A.JS");
    await page.getByRole("textbox", { name: "File name" }).press("Enter");
    await expect(page.getByRole("alert")).toContainText("already exists");
    await page.getByRole("button", { name: "Cancel" }).click();
  });

  test("long press opens the action menu without opening the file", async ({ page }) => {
    const row = item(page, "styles.css");
    // hover() waits for the drawer's slide-in animation to settle before pressing.
    await row.hover();
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(page.getByRole("menu", { name: "Actions for styles.css" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  test("controls meet touch-size and input-size rules", async ({ page }) => {
    await item(page, "main.ts").click();
    for (const name of ["New File", "New Folder", "Actions for main.ts"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    const row = (await item(page, "main.ts").boundingBox())!;
    expect(row.height).toBeGreaterThanOrEqual(44);

    await page.getByRole("button", { name: "New File" }).click();
    const input = page.getByRole("textbox", { name: "File name" });
    const fontSize = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
    for (const name of ["Cancel", "Create"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
  });

  test("created files persist across a reload", async ({ page }, testInfo) => {
    await page.getByRole("button", { name: "New File" }).click();
    await page.getByRole("textbox", { name: "File name" }).fill("kept.js");
    await page.getByRole("textbox", { name: "File name" }).press("Enter");
    await expect(item(page, "kept.js")).toBeVisible();
    await page.reload();
    await openExplorer(page, testInfo.project.name);
    await expect(item(page, "kept.js")).toBeVisible();
  });
});

test.describe("new file template chooser", () => {
  test("creates a file from the HTML page template with its content", async ({ page }, testInfo) => {
    await page.goto("./");
    await openExplorer(page, testInfo.project.name);
    await page.getByRole("button", { name: "New File" }).click();
    const input = page.getByRole("textbox", { name: "File name" });
    await expect(input).toBeFocused();
    await expect(page.getByRole("radio", { name: /Blank/ })).toBeChecked();
    // Inputs stay at 16px+ so iOS does not zoom.
    expect(await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    await input.fill("landing");
    await page.getByRole("radio", { name: /HTML page/ }).check();
    await expect(input).toHaveValue("landing.html");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(item(page, "landing.html")).toBeVisible();
    await expect(page.getByRole("tab", { name: "landing.html", exact: true })).toBeVisible();
    await expect(page.locator(".cm-content")).toContainText("<!doctype html>");
  });
});
