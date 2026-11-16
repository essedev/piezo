import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:4690", ...devices["Desktop Chrome"] },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:4690",
    reuseExistingServer: true,
  },
});
