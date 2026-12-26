import { expect, test, type Page } from "@playwright/test";
import { clearDrafts } from "./drafts.ts";
import { resetLivePatch } from "./live-patch.ts";
import { authorizeClient, callTool } from "./mcp-client.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearDrafts();
});

// PIEZO_SCREENSHOTS=<folder> keeps a picture of each step, in a tall window: the screens scroll.
async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.PIEZO_SCREENSHOTS;
  if (!folder) return;
  const size = page.viewportSize();
  if (size) await page.setViewportSize({ width: size.width, height: 1300 });
  await page.screenshot({ path: `${folder}/${name}.png` });
  if (size) await page.setViewportSize(size);
}

// A song of one track: a held low note on a simple voice, short to render.
function track(note: number): Record<string, unknown> {
  return {
    id: "voce",
    patch: {
      modules: [
        { id: "tastiera-1", type: "keyboard", params: {} },
        { id: "cristallo-1", type: "osc", params: {} },
        { id: "respiro-1", type: "env", params: {} },
        { id: "valvola-1", type: "vca", params: {} },
        { id: "altoparlante-1", type: "output", params: {} },
      ],
      cables: [
        {
          from: { module: "tastiera-1", port: "pitch" },
          to: { module: "cristallo-1", port: "pitch" },
        },
        { from: { module: "tastiera-1", port: "gate" }, to: { module: "respiro-1", port: "gate" } },
        { from: { module: "cristallo-1", port: "out" }, to: { module: "valvola-1", port: "in" } },
        { from: { module: "respiro-1", port: "out" }, to: { module: "valvola-1", port: "cv" } },
        {
          from: { module: "valvola-1", port: "out" },
          to: { module: "altoparlante-1", port: "left" },
        },
      ],
    },
    clips: [
      {
        start_beat: 0,
        length_beats: 4,
        notes: [{ beat: 0, note, velocity: 0.8, length_beats: 2 }],
      },
    ],
  };
}

test("an agent proposes drafts, the user listens, chooses one and judges it", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const token = await authorizeClient(request, page, "Bozze E2E");
  const opened = await callTool(request, token, "start_round", {
    title: "Sigla di prova",
    intent: "Una sigla breve e scura per un video di dieci secondi",
    avoid: ["niente campanelli"],
  });
  expect(opened.isError, JSON.stringify(opened.data)).toBe(false);
  const roundId = (opened.data as { round_id: string }).round_id;
  const songs: string[] = [];
  for (const [title, note, lines] of [
    ["Grave", 36, ["un solo bordone", "niente melodia"]],
    ["Acuta", 72, ["una nota alta"]],
  ] as const) {
    const made = await callTool(request, token, "create_song", {
      title,
      tempo_bpm: 120,
      tracks: [track(note)],
      round_id: roundId,
      commitments: lines,
    });
    expect(made.isError, JSON.stringify(made.data)).toBe(false);
    songs.push((made.data as { song_id: string }).song_id);
  }
  const done = await callTool(request, token, "render_song", { song_id: songs[0], wait_s: 50 });
  expect((done.data as { status: string }).status).toBe("done");
  await callTool(request, token, "discard_draft", {
    song_id: songs[1],
    reason: "troppo brillante",
  });

  await page.goto("/");
  const section = page.getByRole("region", { name: "Bozze" });
  await expect(section.getByText("da scegliere")).toBeVisible();
  await section.getByRole("button", { name: "Apri le bozze Sigla di prova" }).click();
  await expect(page).toHaveURL(new RegExp(`/rounds/${roundId}$`));
  await expect(page.getByRole("heading", { name: "Sigla di prova" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Da evitare" })).toContainText("niente campanelli");

  const grave = page.getByRole("listitem", { name: "Bozza Grave" });
  const acuta = page.getByRole("listitem", { name: "Bozza Acuta" });
  await expect(grave.getByRole("list", { name: "Impegni" })).toContainText("un solo bordone");
  await expect(acuta).toContainText("Scartata: troppo brillante");
  await expect(acuta).toContainText("Non c'è ancora un render");
  await picture(page, "bozze-giro");

  await grave.getByRole("button", { name: "Ascolta Grave" }).click();
  await expect(grave.getByRole("button", { name: "Ferma Grave" })).toBeVisible();
  await grave.getByRole("button", { name: "Ferma Grave" }).click();

  await grave.getByRole("button", { name: "Scegli questa bozza" }).click();
  const form = page.getByRole("form", { name: "Il tuo giudizio" });
  const plane = form.getByRole("slider", { name: "Valenza e attivazione" });
  await plane.scrollIntoViewIfNeeded();
  const box = await plane.boundingBox();
  if (!box) throw new Error("the plane has no box");
  // Unpleasant and calm: the lower left quarter.
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
  await form.getByLabel("Parole").fill("cupa");
  await form.getByLabel("Parole").press("Enter");
  await form.getByRole("button", { name: "Salva il giudizio e usa questa bozza" }).click();
  await expect(form.getByRole("status")).toHaveText("Giudizio salvato.");
  await expect(grave.getByText("scelta", { exact: true })).toBeVisible();
  await expect(grave).toContainText("cupa");
  await picture(page, "bozze-scelta");

  // A draft without an agent render can be rendered and downloaded in place.
  await acuta.getByLabel("Tracce separate").check();
  await acuta.getByRole("button", { name: "Crea render" }).click();
  await expect(acuta.getByRole("link", { name: "Tracce ZIP" })).toBeVisible({ timeout: 20000 });
  await expect(acuta.getByRole("button", { name: "Ascolta Acuta" })).toBeVisible();

  // The novelty threshold is the user's: it stays after a reload.
  const threshold = page.getByLabel("Soglia di novità");
  await expect(threshold).toHaveValue("0,12");
  await threshold.fill("0,05");
  await threshold.press("Enter");
  await page.reload();
  await expect(page.getByLabel("Soglia di novità")).toHaveValue("0,05");

  const seen = await callTool(request, token, "get_round", { round_id: roundId });
  expect((seen.data as { chosen_song_id: string }).chosen_song_id).toBe(songs[0]);

  await page.getByRole("button", { name: "Tutte le bozze" }).click();
  await expect(section.getByText("scelta fatta")).toBeVisible();
  await picture(page, "bozze-menu");
  expect(errors).toEqual([]);
});
