import { randomBytes } from "node:crypto";
import { expect, request as playwrightRequest, test } from "@playwright/test";
import { BASE_URL } from "./account.ts";
import { resetLivePatch } from "./live-patch.ts";
import { authorizeClient, callTool } from "./mcp-client.ts";

// An MCP client authorized on the consent page changes the live patch the user has open: the
// page shows the new module at once, names the client in a notice, and undo takes it back.

test.beforeEach(resetLivePatch);

test("an MCP client adds a module that the open page shows, with a notice", async ({
  page,
  context,
}) => {
  const api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const clientName = `E2E MCP ${randomBytes(4).toString("hex")}`;
  const token = await authorizeClient(api, page, clientName);

  const workspace = await context.newPage();
  const errors: string[] = [];
  workspace.on("pageerror", (error) => errors.push(error.message));
  await workspace.goto("/patch");
  await expect(workspace.getByRole("heading", { name: "Prisma" })).toBeVisible();

  const added = await callTool(api, token, "add_module", {
    module_type: "osc",
    near: "cristallo-1",
    idempotency_key: randomBytes(8).toString("hex"),
  });
  expect(added.isError, JSON.stringify(added.data)).toBe(false);
  expect(added.data).toMatchObject({ module_id: "cristallo-2", label: "Cristallo" });

  const node = workspace.locator('.react-flow__node[data-id="cristallo-2"]');
  await expect(node).toBeVisible();
  await expect(node).toContainText("oscillatore");
  const notice = workspace.getByRole("status").filter({ hasText: clientName });
  await expect(notice).toContainText(`${clientName} ha aggiunto Cristallo`);

  // Undo from the notice takes the client's module away, for the client too.
  await notice.getByRole("button", { name: "Annulla" }).click();
  await expect(node).toHaveCount(0);
  const live = await callTool(api, token, "get_patch");
  const modules = (live.data as { patch: { modules: { id: string }[] } }).patch.modules;
  expect(modules.map((m) => m.id)).not.toContain("cristallo-2");

  // A test note reaches the page; with the audio off the notice says how to hear it.
  const played = await callTool(api, token, "play_test_note", { note: 64 });
  expect(played.data).toMatchObject({ played: true });
  await expect(workspace.getByRole("status").filter({ hasText: "nota di prova" })).toContainText(
    "accendi l'audio",
  );
  expect(errors).toEqual([]);
  await api.dispose();
});
