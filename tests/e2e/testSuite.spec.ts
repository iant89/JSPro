import { expect, test, type Page } from "@playwright/test";

/**
 * Help > Load Test Suite creates a project, and its self-checking scripts pass in the real Compiler and
 * Execution workers. The verdict line is read from the Console, so this is the end to end proof that the
 * suite's assertions hold in JSPro's own runtime (not just in Node).
 */

async function loadSuite(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Load Test Suite/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "Help" }).click();
    await page.getByRole("menuitem", { name: /Load Test Suite/ }).click();
  }
  await expect(page.getByRole("tab", { name: "jspro-test-suite.js", exact: true })).toBeVisible({ timeout: 30_000 });
}

async function showDock(page: Page, tab: RegExp) {
  // Leave the editor first: on phones the Quick-Symbol toolbar disappears on blur, which would shift the dock mid-tap.
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await page.getByRole("tab", { name: tab }).click();
}

test("loads the suite from the Help menu, runs it, and every assertion passes in the worker", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const mobile = testInfo.project.name.startsWith("mobile-");
  await page.goto("./");
  await loadSuite(page, mobile);

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText(/(Completed|Failed) · jspro-test-suite\.js/, { timeout: 150_000 });

  await showDock(page, /^Console/);
  const log = page.getByRole("log", { name: "Console output" });
  // Checked first so a failing assertion is named in the report, not just "Failed".
  await expect(log).not.toContainText("[JSPro FAIL]");
  await expect(page.getByRole("status").first()).toContainText("Completed · jspro-test-suite.js");
  await expect(log).toContainText(/RESULT: ALL \d+ TESTS PASSED/);
  await expect(log).not.toContainText("RESULT:  FAILED");
  await expect(log).toContainText("Outer group");
});

test("the TypeScript variant, trace demo and runtime error demo behave as documented", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const mobile = testInfo.project.name.startsWith("mobile-");
  await page.goto("./");
  await loadSuite(page, mobile);
  const status = page.getByRole("status").first();
  const open = async (name: string) => {
    await page.getByRole("button", { name: "Open file", exact: true }).click();
    await page.getByRole("list", { name: "Files to open" }).getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
  };

  await open("jspro-test-suite.ts");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status).toContainText(/Completed · jspro-test-suite\.ts/, { timeout: 150_000 });
  await showDock(page, /^Console/);
  await expect(page.getByRole("log", { name: "Console output" })).toContainText(/RESULT: ALL \d+ TESTS PASSED/);

  await open("runtime-errors.js");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status).toContainText("Failed", { timeout: 60_000 });
  await expect(page.getByTitle("thrown three calls deep")).toBeVisible();

  await open("trace-demo.js");
  await showDock(page, /^Debugger/);
  await page.getByRole("button", { name: /Record & Trace/ }).click();
  await expect(page.getByText(/steps? recorded/)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText(/The program finished/)).toBeVisible();
  await expect(page.getByText(/Stopped at the step limit/)).toHaveCount(0);
});
