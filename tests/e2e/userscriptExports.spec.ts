import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function runUserscriptCommand(page: Page, projectName: string, title: string): Promise<void> {
  if (isMobile(projectName)) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await drawer.getByRole("button", { name: "Userscript", exact: true }).click();
    await drawer.getByRole("button", { name: title, exact: true }).click();
  } else {
    await page.getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Userscript", exact: true }).click();
    await page.getByRole("menuitem", { name: title, exact: true }).click();
  }
}

// BOM + CRLF + trailing spaces: nothing here may change on export.
const SOURCE = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from("// ==UserScript==\r\n// @name   Demo\r\n// @match  https://example.com/*\r\n// ==/UserScript==\r\nconsole.log( 1 ) ;  \r\n"),
]);

test("exports a .user.js byte for byte and opens it in a new tab", async ({ page, context }, testInfo) => {
  const name = testInfo.project.name;
  await page.goto("./");
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  if (isMobile(name)) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await drawer.getByRole("button", { name: /Import Files/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: /Import Files/ }).click();
  }
  await (await chooser).setFiles({ name: "demo.user.js", mimeType: "text/javascript", buffer: SOURCE });
  await expect(page.getByRole("tab", { name: "demo.user.js", exact: true })).toBeVisible();

  const download = page.waitForEvent("download");
  await runUserscriptCommand(page, name, "Export as .user.js");
  const d = await download;
  expect(d.suggestedFilename()).toBe("demo.user.js");
  expect(Buffer.compare(await readFile((await d.path())!), SOURCE)).toBe(0);

  const popup = context.waitForEvent("page");
  await runUserscriptCommand(page, name, "Open in New Tab");
  const tab = await popup;
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/^blob:/);
  expect(await tab.evaluate(() => document.body.innerText)).toContain("// @name   Demo");
});
