/**
 * Playwright = end-to-end (e2e) tests: a real browser clicks through the real
 * app, like a user would. Unit/integration tests (Vitest, tests/) check pieces;
 * this checks that the pieces work TOGETHER.
 *
 * Run:  npm run test:e2e        (starts the dev server for you if it is not running)
 * First time only: npx playwright install chromium
 */
import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000, // the dev server compiles pages on first visit: be patient
  expect: { timeout: 20_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure", // a step-by-step replay when a test fails
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Start the app before the tests. We use the DEV server on purpose: the fake
  // payment provider (no Razorpay account needed) only exists outside production.
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
