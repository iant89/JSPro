import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const isCI = process.env.CI !== undefined;

/**
 * E2E runs against the production build served under the GitHub Pages base
 * path (/JSPro/), so asset URLs and worker chunks are exercised as deployed.
 *
 * Projects: Desktop Chromium, iPhone (WebKit), Pixel (Chromium).
 * Set PW_PROJECTS=desktop-chromium,mobile-pixel to run a subset where WebKit
 * is not installed.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}/JSPro/`,
    trace: "off",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-iphone", use: { ...devices["iPhone 15"] } },
    { name: "mobile-pixel", use: { ...devices["Pixel 7"] } },
  ].filter((p) => {
    const only = process.env.PW_PROJECTS;
    return only === undefined || only.split(",").includes(p.name);
  }),
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/JSPro/`,
    reuseExistingServer: !isCI,
    timeout: 180_000,
  },
});
