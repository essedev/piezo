import { defineConfig, devices } from "@playwright/test";
import { AUTH_STATE, BASE_URL } from "./e2e/account.ts";

// The page needs the backend: `make test-e2e` builds the engine and migrates the database
// first; servers already running (make dev) are reused.
export default defineConfig({
  testDir: "e2e",
  // Every test edits the one live patch of the E2E user on the server: one at a time.
  workers: 1,
  // A failure keeps its trace (actions, DOM, console, network) in test-results/: the CI
  // uploads it, since a runner leaves nothing else to look at.
  // The specs read the page in Italian; english.spec.ts asks for the other language itself.
  use: {
    baseURL: BASE_URL,
    ...devices["Desktop Chrome"],
    locale: "it-IT",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      dependencies: ["setup"],
      use: { storageState: AUTH_STATE },
    },
  ],
  webServer: [
    {
      command: "uv run uvicorn app.main:app --port 4691",
      cwd: "../backend",
      url: "http://127.0.0.1:4691/health",
      reuseExistingServer: true,
    },
    {
      command: "pnpm dev",
      url: BASE_URL,
      reuseExistingServer: true,
    },
  ],
});
