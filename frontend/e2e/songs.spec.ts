import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches, savePatch } from "./saved-patches.ts";
import { clearSongs } from "./songs.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
  await clearSongs();
});

// PIEZO_SCREENSHOTS=<folder> keeps a picture of the song screen.
async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.PIEZO_SCREENSHOTS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
}

test("a song written by hand in the page: a track, a clip, notes, played and kept", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await savePatch("Giro");
  await page.goto("/");
  await page.getByRole("button", { name: "Nuovo brano" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Brano 1" })).toBeVisible();

  await page.getByRole("button", { name: "Aggiungi traccia" }).click();
  await page
    .getByRole("dialog", { name: "Aggiungi traccia" })
    .getByRole("button", { name: "Giro" })
    .click();
  const lane = page.getByRole("group", { name: "Traccia Giro" });
  await expect(lane).toBeVisible();

  // A click in the first bar of the track makes a clip there and opens its piano roll.
  await lane.click({ position: { x: 30, y: 30 } });
  const roll = page.getByRole("region", { name: "Piano roll" });
  await expect(roll.getByRole("heading", { name: "Giro, battuta 1" })).toBeVisible();
  for (const [note, step] of [
    ["Do4", 1],
    ["Mi4", 5],
    ["Sol4", 9],
    ["Do4", 13],
  ] as const) {
    await roll.getByRole("button", { name: `${note} al passo ${step}`, exact: true }).click();
  }
  await expect(roll.getByRole("button", { name: "Mi4 al passo 5", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("status").filter({ hasText: "Salvato" })).toBeVisible();
  await picture(page, "brano-a-mano");

  // It plays with the page's engine: the clock moves, then it stops.
  await page.getByRole("button", { name: "Suona" }).click();
  await expect(page.getByRole("button", { name: "Ferma" })).toBeVisible();
  await expect(page.getByText(/^[1-9],\d \/ /)).toBeVisible();
  await page.getByRole("button", { name: "Ferma" }).click();
  await expect(page.getByRole("button", { name: "Suona" })).toBeVisible();

  // Kept on the server: after a reload the notes are there.
  await page.reload();
  await page.getByRole("button", { name: "Clip di Giro alla battuta 1" }).click();
  await expect(
    page.getByRole("region", { name: "Piano roll" }).getByRole("button", {
      name: "Sol4 al passo 9",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("a factory voice becomes a track that plays, with nothing saved before", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Nuovo brano" }).click();
  await page.getByRole("button", { name: "Aggiungi traccia" }).click();
  const dialog = page.getByRole("dialog", { name: "Aggiungi traccia" });
  await dialog.getByRole("searchbox", { name: "Cerca una voce" }).fill("acid");
  await picture(page, "voci-di-fabbrica");
  await dialog.getByRole("button", { name: /^Acid bass/ }).click();
  const lane = page.getByRole("group", { name: "Traccia Acid bass" });
  await lane.click({ position: { x: 30, y: 30 } });
  const roll = page.getByRole("region", { name: "Piano roll" });
  await roll.getByRole("button", { name: "Do4 al passo 1", exact: true }).click();
  await page.getByRole("button", { name: "Suona" }).click();
  await expect(page.getByText(/^[1-9],\d \/ /)).toBeVisible();
  await page.getByRole("button", { name: "Ferma" }).click();
});

test("an example song opens as a copy of one's own, and plays", async ({ page }) => {
  await page.goto("/");
  const examples = page.getByRole("list", { name: "Brani di esempio" });
  await expect(examples.getByRole("button")).toHaveCount(4);
  await examples.getByRole("button", { name: "Apri l'esempio Second cup" }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Second cup" })).toBeVisible();
  await expect(page.getByRole("group", { name: /^Traccia / })).toHaveCount(7);
  await picture(page, "brano-di-esempio");
  await page.getByRole("button", { name: "Suona" }).click();
  await expect(page.getByText(/^[1-9],\d \/ /)).toBeVisible();
  // The level in the bar is the song's: the open patch, silent meanwhile, stays under 0.15.
  const level = page.locator("[data-level=left]");
  await expect
    .poll(async () => Number(/\((.*)\)/.exec((await level.getAttribute("style")) ?? "")?.[1]))
    .toBeGreaterThan(0.2);
  // The audio was off before: it goes off again, instead of leaving the open patch playing.
  await page.getByRole("button", { name: "Ferma" }).click();
  await expect(page.getByRole("button", { name: "Stato dell'audio: spento" })).toBeVisible();

  // Among the user's songs now, and the example is still there to copy.
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Apri il brano Second cup" })).toBeVisible();
  await expect(examples.getByRole("button")).toHaveCount(4);
});
