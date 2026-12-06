import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function runFileCommand(page: Page, projectName: string, title: string): Promise<void> {
  // Export File / Export Project (ZIP) live in the File > Export submenu.
  const inExportSubmenu = title.startsWith("Export");
  if (isMobile(projectName)) {
    await page.getByRole("button", { name: "More" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    if (inExportSubmenu) await drawer.getByRole("button", { name: "Export", exact: true }).click();
    await drawer.getByRole("button", { name: new RegExp(title) }).click();
  } else {
    await page.getByRole("menuitem", { name: "File" }).click();
    if (inExportSubmenu) await page.getByRole("menuitem", { name: "Export", exact: true }).click();
    await page.getByRole("menuitem", { name: new RegExp(title) }).click();
  }
}

// BOM + CRLF + trailing spaces + no final newline: nothing here may change.
const SOURCE = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("const   x = 1 ;  \r\nconst y = '😀'\r\n\r\nx+y")]);

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  // Since P3-04 no file opens by itself: wait for the project to be ready (empty-state file list).
  await expect(page.getByRole("list", { name: "Files", exact: true })).toBeVisible();
});

test("imports a file and exports it back byte for byte, alone and in the project ZIP", async ({ page }, testInfo) => {
  const name = testInfo.project.name;
  const chooser = page.waitForEvent("filechooser");
  await runFileCommand(page, name, "Import Files");
  await (await chooser).setFiles({ name: "round-trip.js", mimeType: "text/javascript", buffer: SOURCE });
  await expect(page.getByText("Imported 1 file.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "round-trip.js", exact: true })).toBeVisible();

  // Editing must not rewrite line endings or the BOM: type at the very start and export the edited file.
  const mod = name === "mobile-iphone" ? "Meta" : "Control";
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+Home`);
  await page.keyboard.type("//");
  const EDITED = Buffer.concat([Buffer.from("//"), SOURCE]);

  // The imported file is now the active tab.
  const single = page.waitForEvent("download");
  await runFileCommand(page, name, "Export File");
  const fileDownload = await single;
  expect(fileDownload.suggestedFilename()).toBe("round-trip.js");
  expect(Buffer.compare(await readFile((await fileDownload.path())!), EDITED)).toBe(0);

  const zipEvent = page.waitForEvent("download");
  await runFileCommand(page, name, "Export Project");
  const zipDownload = await zipEvent;
  // WebKit rewrites spaces in download names, so compare loosely.
  expect(zipDownload.suggestedFilename().replace(/[ _]/g, "")).toBe("MyFirstProject.zip");
  const zip = await JSZip.loadAsync(await readFile((await zipDownload.path())!));
  const inZip = Buffer.from(await zip.file("round-trip.js")!.async("uint8array"));
  expect(Buffer.compare(inZip, EDITED)).toBe(0);
});
