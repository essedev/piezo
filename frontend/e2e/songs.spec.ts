import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches, savePatch } from "./saved-patches.ts";
import { changeSong, clearSongs } from "./songs.ts";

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

test("a new song waits for the list, which its number comes from", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/songs", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/");
  const create = page.getByRole("button", { name: "Nuovo brano" });
  await expect(create).toBeDisabled();
  release();
  await expect(create).toBeEnabled();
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
  // The level in the bar is the song's: the open patch, silent meanwhile, stays under 0.15. Its
  // peaks last a moment, so the highest of a few seconds counts.
  const highest = await page.evaluate(async () => {
    const level = document.querySelector("[data-level=left]")!;
    let most = 0;
    for (const start = performance.now(); performance.now() - start < 5000;) {
      await new Promise(requestAnimationFrame);
      most = Math.max(most, Number(/\((.*)\)/.exec(level.getAttribute("style") ?? "")?.[1]));
    }
    return most;
  });
  expect(highest).toBeGreaterThan(0.2);
  // The audio was off before: it goes off again, instead of leaving the open patch playing.
  await page.getByRole("button", { name: "Ferma" }).click();
  await expect(page.getByRole("button", { name: "Stato dell'audio: spento" })).toBeVisible();

  // Among the user's songs now, and the example is still there to copy.
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Apri il brano Second cup" })).toBeVisible();
  await expect(examples.getByRole("button")).toHaveCount(4);
});

async function openExample(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Apri l'esempio Second cup" }).click();
  await expect(page.getByRole("heading", { name: "Second cup" })).toBeVisible();
}

// Counts what the page opens, with the worklet slow to load: time to click again, or to leave.
async function watchAudio(page: Page): Promise<() => Promise<{ states: string[]; songs: number }>> {
  await page.addInitScript(() => {
    const contexts: AudioContext[] = [];
    let songs = 0;
    const load = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = async function (...given) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return load.apply(this, given);
    };
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
    window.AudioWorkletNode = class extends AudioWorkletNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        if (name === "piezo-song") songs++;
      }
    };
    Object.assign(window, {
      heardAudio: () => ({ states: contexts.map((c) => c.state), songs }),
    });
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { heardAudio: () => { states: string[]; songs: number } }).heardAudio(),
    );
}

test("a song asked for twice plays once, and one left while it starts never plays", async ({
  page,
}) => {
  const audio = await watchAudio(page);
  await openExample(page);
  await page.getByRole("button", { name: "Suona" }).dblclick();
  await expect(page.getByText(/^[1-9],\d \/ /)).toBeVisible();
  expect(await audio()).toEqual({ states: ["running"], songs: 1 });
  await page.getByRole("button", { name: "Ferma" }).click();
  await expect(page.getByRole("button", { name: "Stato dell'audio: spento" })).toBeVisible();

  // Back to the menu while the audio is still starting: it goes off by itself, unheard.
  await page.getByRole("button", { name: "Suona" }).click();
  await page.getByRole("button", { name: "Tutti i brani" }).click();
  await expect(page.getByRole("button", { name: "Nuovo brano" })).toBeVisible();
  await expect.poll(audio).toEqual({ states: ["closed", "closed"], songs: 1 });
});

test("a song an agent changes meanwhile shows its new version in the open page", async ({
  page,
}) => {
  await openExample(page);
  await expect(page.getByLabel("Tempo")).toHaveValue("84");
  const id = page.url().split("/").at(-1)!;
  await changeSong(id, (song) => ({ ...song, tempo_bpm: 91 }));
  await expect(page.getByLabel("Tempo")).toHaveValue("91", { timeout: 10_000 });

  // The page's next change builds on it, without a conflict.
  await page.getByLabel("Tempo").fill("92");
  await expect(page.getByRole("status").filter({ hasText: "Salvato" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Tempo")).toHaveValue("92");
});
