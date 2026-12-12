import { defineConfig, devices } from "@playwright/test";

const PORT = 4174;
const remote = process.env.SMOKE_URL?.trim();
const isCI = process.env.CI !== undefined;

/** Base URL with exactly one trailing slash, so relative `goto("./")` stays under /JSPro/. */
const baseURL = remote ? remote.replace(/\/*$/, "/") : `http://localhost:${PORT}/JSPro/`;

/**
 * Post-deploy smoke tests (P8-02). Against a deployed site when SMOKE_URL is set (no web server is started);
 * otherwise against the production build served by `vite preview`. Set SMOKE_SKIP_BUILD=1 to serve an existing dist/.
 * PW_PROJECTS=desktop-chromium,mobile-pixel selects a subset where WebKit is not installed.
 */
export default defineConfig({
  testDir: "./tests/smoke",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [["github"], ["list"]] : "list",
  use: { baseURL, trace: "off" },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-iphone", use: { ...devices["iPhone 15"] } },
    { name: "mobile-pixel", use: { ...devices["Pixel 7"] } },
  ].filter((p) => {
    const only = process.env.PW_PROJECTS;
    return only === undefined || only.split(",").includes(p.name);
  }),
  webServer: remote
    ? undefined
    : {
        command: `${process.env.SMOKE_SKIP_BUILD === "1" ? "" : "npm run build && "}npm run preview -- --port ${PORT} --strictPort`,
        url: baseURL,
        reuseExistingServer: !isCI,
        timeout: 180_000,
      },
});
