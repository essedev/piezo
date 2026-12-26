// A small scripted MCP client for the E2E tests: OAuth 2.1 with PKCE against the dev stack (the
// browser approves on the consent page), then tool calls on the stateless 2026-07-28 protocol,
// one self-contained POST per request, as any client of that revision sends them.
import { createHash, randomBytes } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { BASE_URL } from "./account.ts";

const PROTOCOL = "2026-07-28";
const RESOURCE = `${BASE_URL}/mcp`;
const CALLBACK = "http://127.0.0.1:47133/callback";

/** What a tool call returned: its text parsed as JSON when it is JSON. */
export interface ToolResult {
  isError: boolean;
  data: unknown;
}

/** An access token for `clientName`, approved by the logged-in user in `page`; `asked` runs on
 * the consent page before the approval. */
export async function authorizeClient(
  api: APIRequestContext,
  page: Page,
  clientName: string,
  asked?: () => Promise<void>,
): Promise<string> {
  const registered = await api.post("/register", {
    data: { client_name: clientName, redirect_uris: [CALLBACK] },
  });
  expect(registered.status(), await registered.text()).toBe(201);
  const { client_id: clientId } = (await registered.json()) as { client_id: string };

  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const seen: { callback: URL | null } = { callback: null };
  await page.route(`${CALLBACK}**`, async (route) => {
    seen.callback = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/plain", body: "ok" });
  });
  const authorize = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "patch:read patch:write",
    state: randomBytes(12).toString("base64url"),
    resource: RESOURCE,
  });
  await page.goto(`/authorize?${authorize}`);
  // The page speaks the language of the test.
  const consent = page.getByRole("region", { name: /^(Consent|Consenso)$/ });
  await expect(consent.getByRole("heading", { name: clientName })).toBeVisible();
  await asked?.();
  await consent.getByRole("button", { name: /^(Approve|Approva)$/ }).click();
  await expect.poll(() => seen.callback?.searchParams.get("code") ?? null).not.toBeNull();

  const exchanged = await api.post("/token", {
    form: {
      grant_type: "authorization_code",
      code: seen.callback!.searchParams.get("code") ?? "",
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_verifier: verifier,
      resource: RESOURCE,
    },
  });
  expect(exchanged.status(), await exchanged.text()).toBe(200);
  return ((await exchanged.json()) as { access_token: string }).access_token;
}

/** Calls a tool on /mcp with a bearer token. */
export async function callTool(
  api: APIRequestContext,
  token: string,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolResult> {
  const response = await api.post("/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL,
      "Mcp-Method": "tools/call",
      "Mcp-Name": name,
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "piezo-e2e", version: "1" },
        },
      },
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  const { result } = (await response.json()) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  const text = result.content[0]?.text ?? "";
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON: a Studio page or an error message, kept as text.
  }
  return { isError: result.isError ?? false, data };
}
