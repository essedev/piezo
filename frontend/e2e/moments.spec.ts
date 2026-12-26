import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";
import { clearMoments, openDemo } from "./moments.ts";

const SAVE_TIMEOUT_MS = 20_000;

test.beforeEach(async () => {
  await resetLivePatch();
  await clearMoments();
  await openDemo("voce-semplice");
});

// PIEZO_SCREENSHOTS=<folder> keeps a picture of each step, for the docs and the reviews. The
// screens scroll inside, so a tall picture is taken in a tall window.
async function picture(page: Page, name: string, tall = false): Promise<void> {
  const folder = process.env.PIEZO_SCREENSHOTS;
  if (!folder) return;
  const size = page.viewportSize();
  if (tall && size) await page.setViewportSize({ width: size.width, height: 1500 });
  await page.screenshot({ path: `${folder}/${name}.png` });
  if (tall && size) await page.setViewportSize(size);
}

test("record a moment, find it in the library, listen, judge it and open its patch", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/patch");
  await expect(page.getByLabel("Patch aperta")).toHaveText("Voce semplice");

  // Record starts the audio too; the computer keyboard plays three notes.
  await page.getByRole("button", { name: "Registra" }).click();
  await expect(page.getByRole("button", { name: /^Stato dell'audio: in funzione/ })).toBeVisible();
  const timer = page.getByRole("timer", { name: "Durata della registrazione" });
  await expect(timer).toBeVisible();
  for (const key of ["a", "d", "g"]) {
    await page.keyboard.down(key);
    await page.waitForTimeout(220);
    await page.keyboard.up(key);
    await page.waitForTimeout(80);
  }
  await picture(page, "1-registrazione");
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();

  const save = page.getByRole("dialog", { name: "Salva momento" });
  await expect(save).toContainText("3 note");
  await save.getByLabel("Titolo").fill("Tre note");
  await picture(page, "2-salva-momento");
  await save.getByRole("button", { name: "Salva momento" }).click();
  // Saving renders the moment, measures it and computes its CLAP embedding on the server: under
  // a second here, several on a busy CI runner, past the default five.
  await expect(
    page.getByRole("status").filter({ hasText: "Salvato Tre note: lo trovi in I miei momenti." }),
  ).toBeVisible({ timeout: SAVE_TIMEOUT_MS });

  // The library in the main menu, with the moment's measures in a few words.
  await page.getByRole("button", { name: "Menu principale" }).click();
  const library = page.getByRole("list", { name: "I miei momenti" });
  await expect(library.getByRole("listitem")).toHaveCount(1);
  await expect(library).toContainText("da giudicare");
  await library.getByRole("listitem").scrollIntoViewIfNeeded();
  await picture(page, "3-libreria", true);
  // It plays from there too, and the audio turned off under it ends it at once.
  await library.getByRole("button", { name: "Ascolta Tre note" }).click();
  await expect(library.getByRole("button", { name: "Ferma Tre note" })).toBeVisible();
  await page.getByRole("button", { name: "Ferma l'audio" }).click();
  await expect(library.getByRole("button", { name: "Ascolta Tre note" })).toBeVisible({
    timeout: 1000,
  });
  // Left while its audio is still on the way, it never plays: the audio goes off by itself.
  await page.addInitScript(() => {
    const played = Object.assign(window, { played: 0 });
    window.AudioBufferSourceNode = class extends AudioBufferSourceNode {
      constructor(context: BaseAudioContext, options?: AudioBufferSourceOptions) {
        super(context, options);
        played.played++;
      }
    };
  });
  await page.reload();
  await page.route("**/renders/*/audio", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const arrived = page.waitForResponse("**/renders/*/audio");
  await library.getByRole("button", { name: "Ascolta Tre note" }).click();
  await page.getByRole("button", { name: "Riprendi" }).click();
  await arrived;
  await expect(page.getByRole("button", { name: "Stato dell'audio: spento" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { played: number }).played)).toBe(0);
  await page.unroute("**/renders/*/audio");
  await page.getByRole("button", { name: "Menu principale" }).click();
  await library.getByRole("button", { name: "Apri il momento Tre note" }).click();
  await expect(page).toHaveURL(/\/moments\/[0-9a-f-]{36}$/);

  // The moment: its render plays on the page's context, the outline fills as it goes.
  await expect(page.getByLabel("Titolo del momento")).toHaveValue("Tre note");
  const measures = page.getByRole("definition");
  await expect(page.getByLabel("Misure del render")).toContainText("Altezza");
  await expect(measures.first()).not.toHaveText("silenzio");
  await page.getByRole("button", { name: "Ascolta Tre note" }).click();
  await expect(page.getByRole("button", { name: "Ferma Tre note" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ascolta Tre note" })).toBeVisible({
    timeout: 10_000,
  });

  // The judgment: a point on the plane, two words, a note.
  const plane = page.getByRole("slider", { name: "Valenza e attivazione" });
  await plane.scrollIntoViewIfNeeded();
  const box = await plane.boundingBox();
  if (!box) throw new Error("the plane has no box");
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.8);
  await expect(page.getByText("spiacevole, calmo")).toBeVisible();
  await page.getByLabel("Parole").fill("notte, vetro");
  await page.getByLabel("Parole").press("Enter");
  await expect(page.getByRole("button", { name: "Togli notte" })).toBeVisible();
  await page.getByLabel("Nota").fill("mi ricorda una stanza vuota");
  await page.getByRole("button", { name: "Salva giudizio" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Giudizio salvato." })).toBeVisible();
  const judgments = page.getByRole("list", { name: "Giudizi" });
  await expect(judgments.getByRole("listitem")).toHaveCount(1);
  await expect(judgments).toContainText("spiacevole, calmo · notte, vetro");
  await expect(judgments).toContainText("mi ricorda una stanza vuota");
  await picture(page, "4-momento-giudicato", true);

  // A second judgment, then the first taken back.
  await page.getByLabel("Parole").fill("freddo");
  await page.getByLabel("Parole").press("Enter");
  await page.getByRole("button", { name: "Salva giudizio" }).click();
  await expect(judgments.getByRole("listitem")).toHaveCount(2);
  await judgments.getByRole("button", { name: "Elimina questo giudizio" }).last().click();
  await expect(judgments.getByRole("listitem")).toHaveCount(1);
  await expect(judgments).toContainText("freddo");

  // Its patch opens untitled, named after the moment, ready to be saved.
  await page.getByRole("button", { name: "Apri la patch di questo momento" }).click();
  await expect(page).toHaveURL(/\/patch$/);
  await expect(page.getByLabel("Patch aperta")).toHaveText("Tre note");
  expect(errors).toEqual([]);
});

test("a patch without a keyboard captures a few seconds of itself", async ({ page }) => {
  await openDemo("basso-acido");
  await page.goto("/patch");
  await expect(page.getByLabel("Patch aperta")).toHaveText("Basso acido");
  await page.getByRole("button", { name: "Cattura" }).click();
  const capture = page.getByRole("dialog", { name: "Cattura un momento" });
  await expect(capture).toContainText("Nessuna nota");
  await capture.getByLabel("Durata in secondi").fill("61");
  await expect(capture.getByRole("button", { name: "Salva momento" })).toBeDisabled();
  await capture.getByLabel("Durata in secondi").fill("3");
  await capture.getByRole("button", { name: "Salva momento" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "lo trovi in I miei momenti" }),
  ).toBeVisible();

  await page.getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "I miei momenti" }).click();
  const library = page.getByRole("list", { name: "I miei momenti" });
  await expect(library.getByRole("listitem")).toHaveCount(1);
  await expect(library).toContainText("3 s");
});
