import { createHash } from "node:crypto";
import { expect, type Page, type Route } from "@playwright/test";

/** Opens a project file as a tab: from the empty-state list if nothing is open, else via the tab strip's Open file button. */
export async function openFile(page: Page, name: string): Promise<void> {
  const empty = page.getByRole("list", { name: "Files", exact: true }).getByRole("button", { name, exact: true });
  if (await empty.isVisible()) {
    await empty.click();
  } else {
    await page.getByRole("button", { name: "Open file", exact: true }).click();
    await page.getByRole("list", { name: "Files to open" }).getByRole("button", { name, exact: true }).click();
  }
  await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
}

/**
 * Opens Application Settings from the menu and shows `section` (wide: its tab; phone: its list item, which
 * leads to the detail view). Returns the Settings dialog.
 */
export async function openSettingsSection(page: Page, mobile: boolean, section: string) {
  if (mobile) {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: /Application Settings/ }).click();
  } else {
    await page.getByRole("menuitem", { name: "View" }).click();
    await page.getByRole("menuitem", { name: /Application Settings/ }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole(mobile ? "button" : "tab", { name: section, exact: true }).click();
  return dialog;
}

// ---------------------------------------------------------------------------------------------
// Mobile audit helpers (P7-02). Used by tests/e2e/mobileAudit.spec.ts.
// ---------------------------------------------------------------------------------------------

export interface AuditAllow {
  /** Surface label the entry applies to, or "*" for all. */
  surface: string;
  /** Case-insensitive regexp source matched against `role "name"`. */
  match: string;
  /** Why this element may be smaller than the floor. A written reason is mandatory. */
  reason: string;
}

/** Allow-list for the 44px / 16px checks. Empty by default: every entry needs a written reason. */
export const AUDIT_ALLOW: readonly AuditAllow[] = [];

export interface AuditViolation {
  surface: string;
  kind: "font-size" | "touch-target" | "page-scroll" | "touch-action";
  /** `role "name"` of the element. */
  element: string;
  detail: string;
}

/**
 * Scans the current page for every visible form control (>= 16px) and every visible interactive element
 * (>= 44x44) and for page-level scroll. Reports instead of asserting so callers can aggregate; when
 * AUDIT_FINDINGS_OUT is set, violations are also appended to that file as JSON lines.
 */
export async function scanSurface(page: Page, surface: string, opts: { mobile: boolean }): Promise<AuditViolation[]> {
  const raw = await page.evaluate(
    ({ mobile }) => {
      const out: { kind: string; element: string; detail: string }[] = [];
      const roleOf = (el: Element): string => {
        const explicit = el.getAttribute("role");
        if (explicit) return explicit;
        const tag = el.tagName.toLowerCase();
        if (tag === "a") return "link";
        if (tag === "select") return "combobox";
        if (tag === "textarea") return "textbox";
        if (tag === "input") {
          const t = (el as HTMLInputElement).type;
          return t === "checkbox" ? "checkbox" : t === "radio" ? "radio" : t === "range" ? "slider" : "textbox";
        }
        return tag;
      };
      const nameOf = (el: Element): string => {
        const label = el.getAttribute("aria-label");
        if (label) return label;
        const labelledBy = el.getAttribute("aria-labelledby");
        if (labelledBy) {
          const t = labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
          if (t) return t;
        }
        const lbl = (el as HTMLInputElement).labels?.[0]?.textContent?.trim();
        if (lbl) return lbl;
        const ph = el.getAttribute("placeholder");
        if (ph) return ph;
        return (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
      };
      const visible = (el: Element): boolean => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return (el as HTMLElement).checkVisibility({ checkVisibilityCSS: true, checkOpacity: false });
      };
      const id = (el: Element) => `${roleOf(el)} "${nameOf(el)}"`;

      if (mobile) {
        const fields = document.querySelectorAll<HTMLElement>(
          'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]), textarea, select, .cm-content',
        );
        for (const el of fields) {
          if (!visible(el)) continue;
          const size = parseFloat(getComputedStyle(el).fontSize);
          if (size < 16) out.push({ kind: "font-size", element: id(el), detail: `${size}px (< 16px)` });
        }
        const interactive = document.querySelectorAll<HTMLElement>(
          'button, a[href], input, select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=option], [role=switch], [role=radio], [role=checkbox], [role=treeitem], [role=separator], [role=combobox], [role=link]',
        );
        for (const el of interactive) {
          if (!visible(el)) continue;
          if (el.closest("[inert], [aria-hidden=true]")) continue;
          // Menu dividers carry role=separator but are not controls; only focusable separators (resize handles) are.
          if (el.getAttribute("role") === "separator" && !el.hasAttribute("tabindex")) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 43.5 || r.height < 43.5) {
            out.push({ kind: "touch-target", element: id(el), detail: `${Math.round(r.width * 10) / 10}x${Math.round(r.height * 10) / 10}px (< 44x44)` });
          }
        }
        // Scroll containers must allow panning on both axes.
        for (const el of document.querySelectorAll<HTMLElement>("*")) {
          const cs = getComputedStyle(el);
          const scrolls = /(auto|scroll)/.test(cs.overflowX + cs.overflowY) && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
          if (!scrolls || !visible(el)) continue;
          // Computed `auto` is accepted: html sets `manipulation` and touch-action intersects down the tree,
          // so a container left at `auto` still cannot re-enable double-tap zoom.
          const ta = cs.touchAction;
          const ok = ta === "pan-x pan-y" || ta === "pan-y pan-x" || ta === "auto" || ta === "pan-y" || ta === "pan-x";
          if (!ok) out.push({ kind: "touch-action", element: `${el.tagName.toLowerCase()}.${(el.className?.toString() ?? "").split(" ")[0] ?? ""}`, detail: `touch-action: ${ta} on a scroll container` });
        }
      }
      // The page itself must never scroll.
      window.scrollTo(0, 400);
      const de = document.documentElement;
      if (window.scrollY !== 0 || de.scrollHeight > de.clientHeight || de.scrollWidth > de.clientWidth) {
        out.push({ kind: "page-scroll", element: "document", detail: `scrollY=${window.scrollY}, overflow ${de.scrollWidth - de.clientWidth}x${de.scrollHeight - de.clientHeight}` });
      }
      return out;
    },
    { mobile: opts.mobile },
  );
  const violations: AuditViolation[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    const key = `${v.kind}|${v.element}|${v.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hit = AUDIT_ALLOW.find((a) => (a.surface === "*" || a.surface === surface) && new RegExp(a.match, "i").test(v.element));
    if (hit) continue;
    violations.push({ surface, kind: v.kind as AuditViolation["kind"], element: v.element, detail: v.detail });
  }
  const out = process.env.AUDIT_FINDINGS_OUT;
  if (out && violations.length > 0) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(out, violations.map((v) => JSON.stringify(v)).join("\n") + "\n");
  }
  return violations;
}

/** Scans and fails with a list of `role "name"` + size for each violation. */
export async function auditSurface(page: Page, surface: string, opts: { mobile: boolean }): Promise<void> {
  const violations = await scanSurface(page, surface, opts);
  expect.soft(
    violations.map((v) => `[${surface}] ${v.kind}: ${v.element} is ${v.detail}`),
    `${violations.length} audit violation(s) on "${surface}"`,
  ).toEqual([]);
}

export const PUSH_BASE = "b".repeat(40);
const PUSH_FILES: Record<string, string> = { "main.ts": "console.log('from github');\n", "lib/util.ts": "export const x = 1;\n" };
const blobSha = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");

/** Routes api.github.com and raw.githubusercontent.com for a repo whose util.ts differs from its recorded sha (same shape as commitPush.spec.ts). */
export async function mockGitHubForPush(page: Page): Promise<void> {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const u = new URL(route.request().url());
    const f = PUSH_FILES[decodeURIComponent(u.pathname.split("/").slice(4).join("/"))];
    return route.fulfill({ status: f === undefined ? 404 : 200, headers: cors, body: f ?? "" });
  });
  await page.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const p = decodeURIComponent(new URL(req.url()).pathname).replace("/repos/octo/hello", "");
    if (p === "") return json(route, { default_branch: "main", private: false, size: 1 });
    if (p === "/branches") return json(route, [{ name: "main" }]);
    if (p.startsWith("/commits/")) return route.fulfill({ status: 200, headers: cors, body: PUSH_BASE });
    if (p === "/git/ref/heads/main") return json(route, { object: { sha: PUSH_BASE } });
    if (req.method() === "GET" && p.startsWith("/git/commits/")) return json(route, { tree: { sha: "treeBase" } });
    if (req.method() === "GET" && p.startsWith("/git/trees/")) {
      return json(route, {
        truncated: false,
        tree: Object.entries(PUSH_FILES).map(([path, content], i) => ({
          path,
          mode: "100644",
          type: "blob",
          sha: i === 0 ? blobSha(content) : "0".repeat(40),
          size: content.length,
        })),
      });
    }
    return json(route, { message: "unhandled" }, 404);
  });
}

