import { expect, test, type Page } from "@playwright/test";
import { buildSrcdoc } from "../../src/services/preview/spike/buildSrcdoc";

/**
 * P4-01 spike. Proves, on every profile, that an opaque-origin sandboxed
 * srcdoc iframe can run two mutually-importing project modules through a
 * data: URL import map, apply inlined CSS, and forward console.* with a
 * per-render token. The srcdoc comes from the real spike builder; the iframe
 * is mounted inside the built app page so the host is the deployed origin.
 */

const HTML = `<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head>
<body><div id="box">box</div><script type="module" src="main.js"></script></body></html>`;

const FILES = {
  "styles.css": "#box{width:123px;height:45px;display:block}",
  "main.js": `import { ping } from "./lib/a.js";
console.log("main:start");
console.log(ping(3));
document.getElementById("box").dataset.ran = "yes";`,
  // a and b import each other (cycle) and b imports upward with "../".
  "lib/a.js": `import { pong } from "./b.js";
export function ping(n) { return n <= 0 ? "done" : "ping>" + pong(n - 1); }`,
  "lib/b.js": `import { ping } from "./a.js";
import { tag } from "../util.js";
export function pong(n) { return tag + (n <= 0 ? "done" : ping(n - 1)); }`,
  "util.js": `export const tag = "t:";`,
};

interface Received { token: string; level: string; text: string; source: string }

async function mount(page: Page, srcdoc: string, token: string, sandbox: string): Promise<void> {
  await page.goto("./");
  await page.evaluate(
    ({ srcdoc, token, sandbox }) => {
      const w = window as unknown as { __recv: unknown[]; __frame: HTMLIFrameElement };
      w.__recv = [];
      window.addEventListener("message", (e) => {
        if (e.source !== w.__frame.contentWindow) return;
        const d = e.data as { token?: string };
        if (d?.token === token) w.__recv.push(d);
        else w.__recv.push({ rejected: true });
      });
      const f = document.createElement("iframe");
      f.id = "spike-frame";
      f.setAttribute("sandbox", sandbox);
      f.style.cssText = "position:fixed;left:0;top:0;width:300px;height:200px;z-index:99999";
      w.__frame = f;
      f.srcdoc = srcdoc;
      document.body.appendChild(f);
    },
    { srcdoc, token, sandbox },
  );
}

test.describe("P4-01 preview spike", () => {
  test("opaque-origin srcdoc runs cyclic modules, inlines CSS, forwards console with token", async ({ page }) => {
    const token = "tok-" + Math.random().toString(36).slice(2);
    const { srcdoc } = buildSrcdoc(HTML, "index.html", FILES, token);
    await mount(page, srcdoc, token, "allow-scripts allow-modals allow-forms");

    const frame = page.frameLocator("#spike-frame");
    await expect(frame.locator("#box")).toHaveAttribute("data-ran", "yes");
    const size = await frame.locator("#box").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    expect(size).toEqual({ w: 123, h: 45 });

    await expect
      .poll(async () => (await page.evaluate(() => (window as unknown as { __recv: Received[] }).__recv)).length)
      .toBeGreaterThanOrEqual(2);
    const recv = await page.evaluate(() => (window as unknown as { __recv: Received[] }).__recv);
    expect(recv.map((m) => m.text)).toEqual(["main:start", "ping>t:ping>t:done"]);
    expect(recv.every((m) => m.token === token && m.source === "jspro-preview")).toBe(true);

    // The frame really is opaque-origin: it cannot touch the parent document.
    const opaque = await frame.locator("body").evaluate(() => {
      try { return window.parent.document.title.length >= 0 ? "same-origin" : "?"; } catch { return "opaque"; }
    });
    expect(opaque).toBe("opaque");
    expect(await frame.locator("body").evaluate(() => location.origin)).toBe("null");
  });

  test("messages with a wrong token are not accepted by the parent check", async ({ page }) => {
    const { srcdoc } = buildSrcdoc(HTML, "index.html", FILES, "render-A");
    await mount(page, srcdoc, "render-B", "allow-scripts allow-modals allow-forms");
    await expect
      .poll(async () => (await page.evaluate(() => (window as unknown as { __recv: unknown[] }).__recv)).length)
      .toBeGreaterThanOrEqual(2);
    const recv = await page.evaluate(() => (window as unknown as { __recv: { rejected?: boolean }[] }).__recv);
    expect(recv.every((m) => m.rejected === true)).toBe(true);
  });

  test("forwards errors and unhandled rejections", async ({ page }) => {
    const token = "tok-err";
    const files = { "main.js": `console.warn("w", {a:1}); Promise.reject(new Error("boom")); throw new TypeError("bad");` };
    const { srcdoc } = buildSrcdoc(`<script type="module" src="main.js"></script>`, "index.html", files, token);
    await mount(page, srcdoc, token, "allow-scripts allow-modals allow-forms");
    await expect
      .poll(async () => (await page.evaluate(() => (window as unknown as { __recv: unknown[] }).__recv)).length)
      .toBeGreaterThanOrEqual(3);
    const recv = await page.evaluate(() => (window as unknown as { __recv: Received[] }).__recv);
    const texts = recv.map((m) => m.text);
    expect(texts).toContain('w {"a":1}');
    expect(texts.some((t) => t.includes("bad"))).toBe(true);
    expect(texts.some((t) => t.includes("boom"))).toBe(true);
  });
});
