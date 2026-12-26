import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches, savePatch } from "./saved-patches.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
  await savePatch("Cassa");
  await savePatch("Rullante");
  await savePatch("Pad lento mio");
});

test("folders group the library: create, move into, close, rename and delete", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const library = page.getByRole("list", { name: "Le mie patch" });
  await expect(library.getByRole("button", { name: "Apri Cassa" })).toBeVisible();

  // A new folder, then two patches into it: the first through the folder list of Sposta.
  await page.getByRole("button", { name: "+ Nuova cartella" }).click();
  const naming = page.getByRole("dialog", { name: "Nuova cartella" });
  await naming.getByLabel("Nome").fill("launch teaser");
  await naming.getByRole("button", { name: "Crea" }).click();
  const teaser = library.getByRole("listitem", { name: "Cartella launch teaser" });
  await expect(teaser).toContainText("0");

  await library.getByRole("button", { name: "Sposta Cassa" }).click();
  await page.getByRole("menuitem", { name: "launch teaser" }).click();
  // The folder opens to show where the patch went.
  await expect(teaser.getByRole("button", { name: "Apri Cassa" })).toBeVisible();
  await library.getByRole("button", { name: "Sposta Rullante" }).click();
  await page.getByRole("menuitem", { name: "launch teaser" }).click();
  await expect(teaser.getByRole("button", { name: "Apri Rullante" })).toBeVisible();
  const loose = library.getByRole("listitem", { name: "Fuori dalle cartelle" });
  await expect(loose.getByRole("button", { name: "Apri Pad lento mio" })).toBeVisible();

  // Closed, it keeps its patches out of sight, also after a reload.
  await teaser.getByRole("button", { name: /launch teaser/, expanded: true }).click();
  await expect(teaser.getByRole("button", { name: "Apri Cassa" })).toHaveCount(0);
  await page.reload();
  await expect(
    teaser.getByRole("button", { name: /launch teaser/, expanded: false }),
  ).toBeVisible();
  await expect(teaser).toContainText("2");

  // A new folder straight from Sposta takes the patch with it.
  await library.getByRole("button", { name: "Sposta Pad lento mio" }).click();
  await page.getByRole("menuitem", { name: "Nuova cartella…" }).click();
  await naming.getByLabel("Nome").fill("Prove");
  await naming.getByRole("button", { name: "Crea" }).click();
  const tries = library.getByRole("listitem", { name: "Cartella Prove" });
  await expect(tries.getByRole("button", { name: "Apri Pad lento mio" })).toBeVisible();
  await expect(loose).toHaveCount(0);

  // The same name twice is refused, and the dialog stays.
  await page.getByRole("button", { name: "+ Nuova cartella" }).click();
  await naming.getByLabel("Nome").fill("PROVE");
  await naming.getByRole("button", { name: "Crea" }).click();
  await expect(page.getByRole("status").filter({ hasText: "c'è già una cartella" })).toBeVisible();
  await naming.getByRole("button", { name: "Annulla" }).click();

  await library.getByRole("button", { name: "Rinomina la cartella Prove" }).click();
  const renaming = page.getByRole("dialog", { name: "Rinomina la cartella" });
  await renaming.getByLabel("Nome").fill("Esperimenti");
  await renaming.getByRole("button", { name: "Rinomina" }).click();
  const renamed = library.getByRole("listitem", { name: "Cartella Esperimenti" });
  await expect(renamed).toBeVisible();

  // Deleting a folder keeps its patches.
  await library.getByRole("button", { name: "Elimina la cartella Esperimenti" }).click();
  const deleting = page.getByRole("dialog", { name: "Elimina la cartella" });
  await expect(deleting).toContainText("La patch che contiene resta");
  await deleting.getByRole("button", { name: "Elimina" }).click();
  await expect(renamed).toHaveCount(0);
  await expect(loose.getByRole("button", { name: "Apri Pad lento mio" })).toBeVisible();
  expect(errors).toEqual([]);
});
