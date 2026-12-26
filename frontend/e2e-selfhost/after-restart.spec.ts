import { expect, test } from "@playwright/test";
import { OWNER, SAVED_PATCH } from "./owner.ts";

test("after a restart the account and the saved patch are still there", async ({ page }) => {
  await page.goto("/");
  // The first account exists: a browser that never logged in gets the login, not the form.
  await expect(page.getByRole("form", { name: "Accesso" })).toBeVisible();
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Entra" }).click();
  const library = page.getByRole("list", { name: "Le mie patch" });
  await expect(library.getByRole("button", { name: `Apri ${SAVED_PATCH}` })).toBeVisible();
});
