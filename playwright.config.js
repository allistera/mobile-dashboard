import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

// CI tests the production build (`vp build` runs first) through `vp preview`;
// locally the dev server is faster to iterate against.
const usePreview = Boolean(process.env.CI);
const port = usePreview ? 4173 : 5173;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.e2e.js",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  outputDir: join(tmpdir(), "mobile-dashboard-playwright-results"),
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    // the built app registers a service worker; requests it served would
    // bypass the tests' page.route() mocks of Home Assistant
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: usePreview
      ? `vp preview --host 127.0.0.1 --port ${port} --strictPort`
      : "vp dev --host 127.0.0.1",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
