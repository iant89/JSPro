import { expect, test } from "@playwright/test";
import { openFile } from "./helpers";

test("Record & Trace, then step through the recording and see the current step in the editor", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const mod = testInfo.project.name === "mobile-iphone" ? "Meta" : "Control";
  await page.goto("./");
  await openFile(page, "main.ts");
  await page.locator(".cm-content").click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.insertText("function add(a: number, b: number) {\n  const sum = a + b;\n  return sum;\n}\nconst total = add(2, 3);\nconsole.log(total);\n");

  // Leave the editor first: on phones the Quick-Symbol toolbar disappears on blur, which would shift the dock mid-tap.
  await page.getByRole("contentinfo", { name: "Status bar" }).click();
  await page.getByRole("tab", { name: /^Debugger/ }).click();
  await expect(page.getByText(/No trace yet/)).toBeVisible();
  const step = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(step("Step Forward")).toBeDisabled();

  // The first run downloads the compiler (several MB), so allow it time.
  await page.getByRole("button", { name: /Record & Trace/ }).click();
  await expect(page.getByText(/steps? recorded/)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText(/The program finished/)).toBeVisible();

  for (const name of ["Step Forward", "Step Over", "Step Into"]) {
    const box = await step(name).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }

  await step("Step Forward").click();
  await expect(page.getByText(/^Step 1 of/)).toBeVisible();
  // The declaration is not a step (it is hoisted); the first step is the call.
  await expect(page.locator(".cm-statement-active").first()).toContainText("const total = add(2, 3);");

  // Over the call: skips its body and lands on the next statement.
  await step("Step Over").click();
  await expect(page.locator(".cm-statement-active").first()).toContainText("console.log(total)");
  // Back is one recorded frame, so it passes through the call's return marker before the call itself.
  await step("Step Back").click();
  await expect(page.getByText(/Function returned/)).toBeVisible();
  await step("First Step").click();
  await expect(page.locator(".cm-statement-active").first()).toContainText("const total = add(2, 3);");

  // Into the call: the call stack names the function and its locals are captured.
  await step("Step Into").click();
  await expect(page.getByText("Call stack").locator("..").getByRole("button", { name: /add/ })).toBeVisible();
  await expect(page.getByText("a:", { exact: false }).first()).toBeVisible();

  await step("Last Step").click();
  await expect(step("Step Forward")).toBeDisabled();
  await step("First Step").click();
  await expect(page.getByText(/^Step 1 of/)).toBeVisible();
});
