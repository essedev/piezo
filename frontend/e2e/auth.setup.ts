import { spawnSync } from "node:child_process";
import { expect, test as setup } from "@playwright/test";
import { AUTH_STATE, BACKEND_DIR, BASE_URL, E2E_USER } from "./account.ts";

// Same path as a person: the account CLI, never a shortcut into the database.
function cli(...args: string[]) {
  return spawnSync("uv", ["run", "python", "-m", "app.users.cli", ...args], {
    cwd: BACKEND_DIR,
    input: `${E2E_USER.password}\n`,
    encoding: "utf8",
  });
}

setup("log in the E2E user", async ({ request }) => {
  // Reset the password if the account exists (it also closes its old sessions), else create it.
  const reset = cli("set-password", "--email", E2E_USER.email, "--password-stdin");
  if (reset.status !== 0) {
    const created = cli(
      "create",
      "--email",
      E2E_USER.email,
      "--name",
      E2E_USER.name,
      "--password-stdin",
    );
    expect(created.status, `${reset.stderr}\n${created.stderr}`).toBe(0);
  }

  const response = await request.post("/api/auth/login", {
    data: { email: E2E_USER.email, password: E2E_USER.password },
    // A browser sends it on every POST; the backend refuses unsafe requests without it.
    headers: { Origin: BASE_URL },
  });
  expect(response.status(), await response.text()).toBe(200);
  await request.storageState({ path: AUTH_STATE });
});
