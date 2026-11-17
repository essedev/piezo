import { expect, test } from "@playwright/test";
import { E2E_USER } from "./account.ts";
import { resetLivePatch } from "./live-patch.ts";

// A browser that has never logged in.
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(resetLivePatch);

test("the page asks to log in and lets the user out", async ({ page }) => {
  await page.goto("/");
  const enter = page.getByRole("button", { name: "Entra" });

  await page.getByLabel("Email").fill(E2E_USER.email);
  await page.getByLabel("Password").fill("not the password");
  await enter.click();
  await expect(page.getByRole("alert")).toHaveText("Email o password non corretti.");

  await page.getByLabel("Password").fill(E2E_USER.password);
  await enter.click();
  // After login, the main menu; "Riprendi" goes back to the live patch.
  await page.getByRole("button", { name: "Riprendi" }).click();
  await expect(page).toHaveURL(/\/patch$/);
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
  // The session survives a reload, on the same screen.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();

  // Logging out revokes the session: a reload stays on the login screen.
  await page.getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Esci dall'account" }).click();
  await expect(enter).toBeVisible();
  await page.reload();
  await expect(enter).toBeVisible();
});
