// Rooktest voor de site: zie tests/smoke.spec.js. Draait in GitHub Actions voor elke publicatie.
// Lokaal: npm install, npx playwright install chromium, npx playwright test
// (met de Edge van je computer: PW_CHANNEL=msedge npx playwright test)
const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 4 : 3,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: "http://localhost:8080",
    ...devices["Desktop Chrome"],
    channel: process.env.PW_CHANNEL || undefined,
    // geen animaties: de wereldbol draait dan meteen naar zijn plaats
    reducedMotion: "reduce",
    locale: "nl-BE",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium" }],
  webServer: {
    command: "npx http-server site -p 8080 -c-1 -s",
    url: "http://localhost:8080/index.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
