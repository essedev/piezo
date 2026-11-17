import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches } from "./saved-patches.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
});

test("the main menu leads to the live patch, a new one and back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");

  // What is open now (untitled, named after its demo), and an empty library that says how to
  // fill it.
  const open = page.getByRole("region", { name: "Patch aperta" });
  await expect(open).toContainText("Primo giro");
  await expect(open).toContainText("8 moduli");
  await expect(page.getByRole("region", { name: "Le mie patch" })).toContainText(
    "Non hai ancora patch salvate",
  );

  // The audio starts from the card: the header shows only its status, with no start of its own.
  await expect(page.getByRole("button", { name: "Avvia l'audio" })).toHaveCount(0);
  await open.getByRole("button", { name: "Ascolta" }).click();
  await expect(page.getByRole("button", { name: /^Stato dell'audio: in funzione/ })).toBeVisible();

  // Riprendi goes to the workspace, the sound goes on; the browser's back button returns here.
  await open.getByRole("button", { name: "Riprendi" }).click();
  await expect(page).toHaveURL(/\/patch$/);
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ferma l'audio" })).toBeVisible();
  await page.goBack();
  await expect(open).toBeVisible();

  // While it plays, the card offers to stop it.
  await open.getByRole("button", { name: "Ferma l'audio" }).click();
  await expect(open.getByRole("button", { name: "Ascolta" })).toBeVisible();

  // A new empty patch replaces the live one, and undo brings it back.
  await page.getByRole("button", { name: /Patch vuota/ }).click();
  await expect(page).toHaveURL(/\/patch$/);
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await page
    .getByRole("status")
    .filter({ hasText: "Nuova patch vuota" })
    .getByRole("button", { name: "Annulla" })
    .click();
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();

  // The logo is the way back to the main menu too.
  await page.getByRole("button", { name: "Menu principale" }).click();
  await expect(open).toBeVisible();
  expect(errors).toEqual([]);
});
