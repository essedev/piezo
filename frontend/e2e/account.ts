// The E2E account and where its logged-in browser state is kept between the setup and the tests.
import { fileURLToPath } from "node:url";

/** The page under test, served by Vite with the backend behind its proxy; deploy/selfhost-smoke.sh
 * passes the address of the self-hosted stack instead. */
export const BASE_URL = process.env.PIEZO_E2E_URL ?? "http://localhost:4690";

/** The account the E2E tests log in with, created in the dev database by the setup project. */
export const E2E_USER = {
  email: "e2e@piezo.test",
  name: "E2E",
  password: "piezo-e2e-password",
};

/** Cookies of the logged-in E2E user (a secret of the dev database: gitignored). */
export const AUTH_STATE = fileURLToPath(new URL(".auth/user.json", import.meta.url));

/** The backend folder, where the account CLI runs. */
export const BACKEND_DIR = fileURLToPath(new URL("../../backend", import.meta.url));
