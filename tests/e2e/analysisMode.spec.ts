import { expect, test, type Page } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

async function openSettings(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Application Settings/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Application Settings/ }).click();
  }
  const drawer = page.getByRole("dialog", { name: "Settings" });
  await expect(drawer).toBeVisible();
  return drawer;
}

test("the analysis mode is per project, persists across reload, re-analyzes and drives the indicator", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const mobile = isMobile(testInfo.project.name);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();

  // A TypeScript file shows the fixed indicator.
  await page.getByRole("list", { name: "Files", exact: true }).getByRole("button", { name: "main.ts", exact: true }).click();
  const indicator = page.getByTestId("analysis-mode");
  await expect(indicator).toHaveText("TypeScript (strict)");

  // A JavaScript file with a DOM null access: a warning in JavaScript mode.
  if (!(await page.getByRole("heading", { name: "EXPLORER" }).isVisible())) {
    if (mobile) await page.getByRole("button", { name: "Toggle Explorer" }).click();
    else {
      await page.getByRole("menuitem", { name: "View" }).click();
      await page.getByRole("menuitem", { name: /Toggle Explorer/ }).click();
    }
  }
  await page.getByRole("button", { name: "New File" }).click();
  await page.getByRole("textbox", { name: "File name" }).fill("dom.js");
  await page.getByRole("textbox", { name: "File name" }).press("Enter");
  await expect(page.getByRole("tab", { name: "dom.js", exact: true })).toBeVisible();
  await expect(indicator).toHaveText("JavaScript");
  if (mobile) await page.keyboard.press("Escape"); // the Explorer is a slide-over on phones
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.type('document.getElementById("x").value;');
  const problemsTab = page.getByRole("tab", { name: /^Problems/ });
  await expect(problemsTab.getByRole("img", { name: /Problems: \d+ warnings?/ })).toBeVisible({ timeout: 90_000 });

  // Switch to type checking: the same finding becomes an error, and the indicator follows.
  let drawer = await openSettings(page, mobile);
  const radio = drawer.getByRole("radio", { name: "JavaScript + type checking" });
  const box = (await radio.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(indicator).toHaveText("JavaScript + type checking");
  await expect(problemsTab.getByRole("img", { name: /Problems: \d+ errors?/ })).toBeVisible({ timeout: 30_000 });

  // The choice survives a reload.
  await page.reload();
  await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  drawer = await openSettings(page, mobile);
  await expect(drawer.getByRole("radio", { name: "JavaScript + type checking" })).toHaveAttribute("aria-checked", "true");
});
