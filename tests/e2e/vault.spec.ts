import { expect, test, type Page } from "@playwright/test";

/**
 * P6C-04: the credential vault UI against the built site, with the real Vault worker and real Argon2id.
 * Create, add a token, lock, unlock (with a wrong attempt), reload (the vault stays, locked), and the
 * token never appears in the DOM, localStorage or any IndexedDB record.
 */
const TOKEN = "ghp_E2EUIVAULTSECRET1234567890abcdef";
const PASSWORD = "correct horse battery staple";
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
  await expect(drawer.getByRole("heading", { name: "CREDENTIAL VAULT" })).toBeVisible();
  return drawer;
}

/** Every stored value of every IndexedDB database, as text, plus localStorage: where a plaintext token could hide. */
async function storedText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const parts: string[] = [JSON.stringify({ ...localStorage })];
    const dbs = (await indexedDB.databases?.()) ?? [];
    const decoder = new TextDecoder();
    const flatten = (value: unknown): string => {
      if (value instanceof Uint8Array) return decoder.decode(value) + "|" + Array.from(value).join(",");
      if (value instanceof ArrayBuffer) return flatten(new Uint8Array(value));
      if (Array.isArray(value)) return value.map(flatten).join("|");
      if (value !== null && typeof value === "object") return Object.values(value).map(flatten).join("|");
      return String(value);
    };
    for (const info of dbs) {
      if (info.name === undefined) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(info.name as string);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      for (const storeName of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const req = db.transaction(storeName, "readonly").objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        parts.push(flatten(rows));
      }
      db.close();
    }
    return parts.join("\n");
  });
}

test.describe("credential vault UI", () => {
  test("create, add a token, lock, unlock, reload, and the token is never in the DOM or storage", async ({ page }, testInfo) => {
    const mobile = isMobile(testInfo.project.name);
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    // No vault yet: no lock icon in the TopBar.
    await expect(page.getByRole("button", { name: /Credential vault (un)?locked/ })).toHaveCount(0);

    let drawer = await openSettings(page, mobile);
    await drawer.getByRole("button", { name: "Create a credential vault" }).click();
    await drawer.getByLabel("New vault password").fill(PASSWORD);
    await drawer.getByLabel("Confirm password").fill(PASSWORD);
    await drawer.getByRole("checkbox").check();
    const createStarted = Date.now();
    await drawer.getByRole("button", { name: "Create vault" }).click();
    await expect(drawer.getByRole("button", { name: "Lock now" })).toBeVisible({ timeout: 30_000 });
    console.log(`[${testInfo.project.name}] vault create (Argon2id) took ${Date.now() - createStarted} ms`);

    await drawer.getByLabel("GitHub token", { exact: true }).fill(TOKEN);
    await drawer.getByRole("button", { name: "Save token" }).click();
    await expect(drawer.getByRole("list", { name: "Stored tokens" })).toBeVisible();
    await expect(drawer.getByLabel("GitHub token", { exact: true })).toHaveValue("");
    expect(await page.content()).not.toContain(TOKEN);
    expect(await storedText(page)).not.toContain(TOKEN);

    // The TopBar shows the unlocked state; lock from Settings.
    await drawer.getByRole("button", { name: "Lock now" }).click();
    await expect(drawer.getByText("The vault is locked.")).toBeVisible();

    // Reload: the vault is still there, locked.
    await page.reload();
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Credential vault locked. Unlock" })).toBeVisible();
    expect(await storedText(page)).not.toContain(TOKEN);

    // Unlock through the TopBar dialog: one wrong attempt, then the right one, with progress while deriving.
    await page.getByRole("button", { name: "Credential vault locked. Unlock" }).click();
    const dialog = page.getByRole("dialog", { name: "Unlock credential vault" });
    await dialog.getByLabel("Vault password").fill("this is not the password");
    await dialog.getByRole("button", { name: "Unlock" }).click();
    await expect(dialog.getByRole("alert")).toContainText("4 attempts left");
    await dialog.getByLabel("Vault password").fill(PASSWORD);
    const unlockStarted = Date.now();
    await dialog.getByRole("button", { name: "Unlock" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    console.log(`[${testInfo.project.name}] vault unlock (Argon2id) took ${Date.now() - unlockStarted} ms`);
    await expect(page.getByRole("button", { name: "Credential vault unlocked. Lock now" })).toBeVisible();

    // The saved token is listed by label only; erasing needs a confirmation.
    drawer = await openSettings(page, mobile);
    await expect(drawer.getByRole("list", { name: "Stored tokens" }).getByText("GitHub token", { exact: true })).toBeVisible();
    expect(await page.content()).not.toContain(TOKEN);
    await drawer.getByRole("button", { name: "Erase vault" }).click();
    await drawer.getByRole("alertdialog", { name: "Confirm erase credential vault" }).getByRole("button", { name: "Erase vault" }).click();
    await expect(drawer.getByRole("button", { name: "Create a credential vault" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Credential vault (un)?locked/ })).toHaveCount(0);
  });

  test("the vault controls meet the mobile rules: 16px inputs and 44px targets", async ({ page }, testInfo) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { name: "JSPro" })).toBeVisible();
    const drawer = await openSettings(page, isMobile(testInfo.project.name));
    await drawer.getByRole("button", { name: "Create a credential vault" }).click();
    const fields = [drawer.getByLabel("New vault password"), drawer.getByLabel("Confirm password")];
    for (const field of fields) {
      const size = await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size).toBeGreaterThanOrEqual(16);
      const box = await field.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    for (const button of await drawer.getByRole("button", { name: /Create vault|Cancel/ }).all()) {
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
