import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/account.ts";

// The page of a self-hosted stack just installed, run by deploy/selfhost-smoke.sh, which starts
// the stack and passes its address: these tests create its first account, so they need a
// database without users and never touch the development one.
export default defineConfig({
  testDir: "e2e-selfhost",
  outputDir: "test-results/selfhost",
  workers: 1,
  // The specs read the page in Italian.
  use: {
    baseURL: BASE_URL,
    ...devices["Desktop Chrome"],
    locale: "it-IT",
    trace: "retain-on-failure",
  },
});
