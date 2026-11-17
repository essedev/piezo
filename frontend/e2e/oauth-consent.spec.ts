import { createHash, randomBytes } from "node:crypto";
import { expect, request as playwrightRequest, test } from "@playwright/test";
import { BASE_URL, E2E_USER } from "./account.ts";

// The browser side of an MCP client's authorization: this script plays the client (dynamic
// registration, PKCE, the code exchange), the browser logs in and approves on the consent
// page. Then the page lists the client and revokes it, and its refresh token stops working.

// A browser that has never logged in, as when a terminal client opens the authorization URL.
test.use({ storageState: { cookies: [], origins: [] } });

const CALLBACK = "http://127.0.0.1:47123/callback";
// Another port than the registered one: terminal clients pick a new one at every run.
const PRESENTED = "http://127.0.0.1:47124/callback";
const RESOURCE = `${BASE_URL}/mcp`;

const base64url = (bytes: Buffer) => bytes.toString("base64url");

test("an MCP client is authorized on the consent page and revoked from the workspace", async ({
  page,
}) => {
  const api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const clientName = `E2E client ${randomBytes(4).toString("hex")}`;
  const registered = await api.post("/register", {
    data: { client_name: clientName, redirect_uris: [CALLBACK] },
  });
  expect(registered.status(), await registered.text()).toBe(201);
  const { client_id: clientId } = (await registered.json()) as { client_id: string };

  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const state = base64url(randomBytes(12));

  // The client's loopback listener: the browser lands here with the code.
  const seen: { callback: URL | null } = { callback: null };
  await page.route(`${PRESENTED}**`, async (route) => {
    seen.callback = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/plain", body: "ok" });
  });

  const authorize = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: PRESENTED,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "patch:read patch:write",
    state,
    resource: RESOURCE,
  });
  await page.goto(`/authorize?${authorize}`);
  await expect(page).toHaveURL(/\/consent\?request=/);

  // Not logged in yet: the login comes first, on the same page.
  await page.getByLabel("Email").fill(E2E_USER.email);
  await page.getByLabel("Password").fill(E2E_USER.password);
  await page.getByRole("button", { name: "Entra" }).click();

  const consent = page.getByRole("region", { name: "Consenso" });
  await expect(consent.getByRole("heading", { name: clientName })).toBeVisible();
  await expect(consent).toContainText("127.0.0.1:47124");
  await expect(consent).toContainText("il nome non è verificato");
  // Reading only: the user leaves out writing.
  await consent.getByRole("checkbox", { name: /Modificare/ }).uncheck();
  await consent.getByRole("button", { name: "Approva" }).click();
  await expect.poll(() => seen.callback?.searchParams.get("code") ?? null).not.toBeNull();

  const back = seen.callback!;
  expect(back.searchParams.get("state")).toBe(state);
  expect(back.searchParams.get("iss")).toBe(BASE_URL);

  const exchanged = await api.post("/token", {
    form: {
      grant_type: "authorization_code",
      code: back.searchParams.get("code") ?? "",
      client_id: clientId,
      redirect_uri: PRESENTED,
      code_verifier: verifier,
      resource: RESOURCE,
    },
  });
  expect(exchanged.status(), await exchanged.text()).toBe(200);
  const tokens = (await exchanged.json()) as { refresh_token: string; scope: string };
  expect(tokens.scope).toBe("patch:read");

  // The workspace lists the client; revoking it ends its access at once.
  await page.goto("/patch");
  await page.getByRole("menuitem", { name: "Connessioni" }).click();
  await page.getByRole("menuitem", { name: "Client collegati…" }).click();
  const panel = page.getByRole("menu", { name: "Client collegati" });
  const row = panel.getByText(clientName, { exact: true }).locator("xpath=../..");
  await expect(row).toContainText("Legge la patch");
  await row.getByRole("button", { name: "Revoca" }).click();
  await expect(panel.getByText(clientName, { exact: true })).toHaveCount(0);

  const refreshed = await api.post("/token", {
    form: { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId },
  });
  expect(refreshed.status()).toBe(400);
  expect(((await refreshed.json()) as { error: string }).error).toBe("invalid_grant");
  await api.dispose();
});
