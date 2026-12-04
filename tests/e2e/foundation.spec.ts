import { expect, test } from "@playwright/test";

const isMobile = (projectName: string) => projectName.startsWith("mobile-");

test.describe("foundation", () => {
  test("loads under the GitHub Pages base path without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    const response = await page.goto("./");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("survives a hard refresh", async ({ page }) => {
    await page.goto("./");
    await page.reload();
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
  });

  test("viewport meta locks zoom", async ({ page }) => {
    await page.goto("./");
    const content = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(content).toBe(
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
    );
  });

  test("touch-action manipulation is applied globally", async ({ page }) => {
    await page.goto("./");
    const touchAction = await page.evaluate(() => getComputedStyle(document.documentElement).touchAction);
    expect(touchAction).toBe("manipulation");
  });

  test("form controls compute to at least 16px", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "16px floor is a mobile requirement");
    await page.goto("./");
    // No inputs exist yet in the shell, so inject one of each to verify the global rule.
    const sizes = await page.evaluate(() => {
      const host = document.createElement("div");
      host.innerHTML =
        '<input aria-label="i"><textarea aria-label="t"></textarea><select aria-label="s"></select><div class="cm-content"></div>';
      document.body.appendChild(host);
      const result = [...host.children].map((el) => parseFloat(getComputedStyle(el).fontSize));
      host.remove();
      return result;
    });
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16);
  });

  test("page itself does not scroll", async ({ page }) => {
    await page.goto("./");
    const scroll = await page.evaluate(() => {
      window.scrollTo(0, 500);
      return {
        scrollY: window.scrollY,
        overflow: getComputedStyle(document.body).overflow,
      };
    });
    expect(scroll.scrollY).toBe(0);
    expect(scroll.overflow).toBe("hidden");
  });

  test("gesturestart is cancelled by default", async ({ page }) => {
    await page.goto("./");
    // The lock is attached in a React effect, which can run after the load event
    // (seen on WebKit), so wait for the app to render and then poll.
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const event = new Event("gesturestart", { cancelable: true });
          document.dispatchEvent(event);
          return event.defaultPrevented;
        }),
      )
      .toBe(true);
  });
});
