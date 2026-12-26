import { expect, request as playwrightRequest, test } from "@playwright/test";
import { BASE_URL } from "../e2e/account.ts";
import { authorizeClient, callTool } from "../e2e/mcp-client.ts";
import { OWNER, SAVED_PATCH } from "./owner.ts";

test("a new installation creates its account, plays a demo and lets an MCP client in", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await expect(page.getByRole("form", { name: "Primo account" })).toBeVisible();
  await page.getByLabel("Nome").fill(OWNER.name);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel(/^Password/).fill(OWNER.password);
  await page.getByLabel("Ripeti la password").fill("something else");
  await page.getByRole("button", { name: "Crea l'account" }).click();
  await expect(page.getByRole("alert")).toHaveText("Le due password non coincidono.");
  await page.getByLabel("Ripeti la password").fill(OWNER.password);
  await page.getByRole("button", { name: "Crea l'account" }).click();

  // Logged in at once, on the main menu, which says what the image without the model lacks.
  await expect(page.getByText(OWNER.email)).toBeVisible();
  await expect(page.getByText(/Ricerca per descrizione spenta/)).toBeVisible();
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);

  // A demo that plays on its own: the engine loads in the audio thread and the meter moves.
  await page.getByRole("button", { name: /Primo giro/ }).click();
  await expect(page).toHaveURL(/\/patch$/);
  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect(page.getByRole("button", { name: /^Stato dell'audio: in funzione/ })).toBeVisible();
  const level = () =>
    page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>('[data-level="left"]');
      return Number(bar?.style.transform.match(/scaleX\(([^)]+)\)/)?.[1] ?? 0);
    });
  await expect.poll(level, { timeout: 5000 }).toBeGreaterThan(0.05);

  await page.keyboard.press("ControlOrMeta+Shift+s");
  const saveAs = page.getByRole("dialog", { name: "Salva come" });
  await saveAs.getByLabel("Nome").fill(SAVED_PATCH);
  await saveAs.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByLabel("Patch aperta")).toHaveText(SAVED_PATCH);

  // An MCP client: registration, consent in the page, token, a call on the same patch.
  const api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const token = await authorizeClient(api, page, "Self-host check");
  const live = await callTool(api, token, "get_patch");
  expect(live.isError, JSON.stringify(live.data)).toBe(false);
  expect(JSON.stringify(live.data)).toContain("carillon-1");
  await api.dispose();
  expect(errors).toEqual([]);
});
