import { expect, test } from "@playwright/test";

test("the Compiler worker is not requested until the boot splash is gone,", async ({ page }) => {
  let workerRequestedAt: number | null = null;
  page.on("request", (r) => {
    if (/compiler\.worker/.test(r.url()) && workerRequestedAt === null) workerRequestedAt = Date.now();
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __splashGoneAt?: number };
    new MutationObserver((_m, obs) => {
      if (document.getElementById("boot-splash") === null && document.getElementById("root")?.childElementCount) {
        w.__splashGoneAt = Date.now();
        obs.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("./");
  await expect.poll(() => workerRequestedAt, { timeout: 15_000 }).not.toBeNull();
  const splashGoneAt = await page.evaluate(() => (window as unknown as { __splashGoneAt?: number }).__splashGoneAt ?? null);
  expect(splashGoneAt).not.toBeNull();
  expect(workerRequestedAt!).toBeGreaterThanOrEqual(splashGoneAt!);
});
