import { expect, test, type Page } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

const SOURCE = [
  "// ==UserScript==",
  "// @name         Demo",
  "// @match        https://example.com/*",
  "// @grant        none",
  "// ==/UserScript==",
  "console.log('hi');",
  "",
].join("\r\n");

async function menuPath(page: Page, projectName: string, path: string[]): Promise<void> {
  if (isMobile(projectName)) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    // The drawer lists every command under its category heading; only submenus need expanding.
    for (const title of path.slice(1)) await drawer.getByRole("button", { name: title, exact: true }).click();
  } else {
    await page.getByRole("menuitem", { name: path[0]!, exact: true }).click();
    for (const title of path.slice(1)) await page.getByRole("menuitem", { name: new RegExp(`^${title}`) }).click();
  }
}

test("opens the Userscript Editor, applies a name change as one edit, and undo restores it", async ({ page }, testInfo) => {
  const name = testInfo.project.name;
  await page.goto("./");
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  if (isMobile(name)) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await drawer.getByRole("button", { name: "Import Files" }).click();
  } else {
    await page.getByRole("menuitem", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: /Import Files/ }).click();
  }
  await (await chooser).setFiles({ name: "demo.user.js", mimeType: "text/javascript", buffer: Buffer.from(SOURCE) });
  await expect(page.getByRole("tab", { name: "demo.user.js", exact: true })).toBeVisible();

  // The mobile drawer lists the File commands in a submenu; desktop also has a TopBar button.
  if (isMobile(name)) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await drawer.getByRole("button", { name: "Userscript", exact: true }).click();
    await drawer.getByRole("button", { name: "Userscript Editor", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "Userscript Editor" }).click();
  }
  const editor = page.getByRole("dialog", { name: "USERSCRIPT EDITOR" });
  await expect(editor).toBeVisible();

  // Mobile rules: inputs are 16px or larger, controls are at least 44px.
  const nameInput = editor.getByLabel("Name", { exact: true });
  await expect(nameInput).toHaveValue("Demo");
  const fontSize = await nameInput.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);
  const box = await editor.getByRole("button", { name: "Add match" }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const remove = await editor.getByRole("button", { name: "Remove match 1" }).boundingBox();
  expect(remove!.width).toBeGreaterThanOrEqual(44);
  expect(remove!.height).toBeGreaterThanOrEqual(44);
  if (isMobile(name)) {
    const panel = await editor.boundingBox();
    expect(panel!.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1);
  }

  await nameInput.fill("Renamed");
  await editor.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Userscript metadata updated.")).toBeVisible();
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor).toBeHidden();

  const text = () => page.locator(".cm-content").innerText();
  await expect.poll(text).toContain("@name         Renamed");
  await menuPath(page, name, ["Edit", "Undo"]);
  await expect.poll(text).toContain("@name         Demo");
});
