// The page in English: the main screens show and speak no Italian, and the language is a choice
// that stays. The other specs read the page in Italian.
import { expect, test, type Page } from "@playwright/test";
import { E2E_USER } from "./account.ts";
import { clearDrafts } from "./drafts.ts";
import { resetLivePatch } from "./live-patch.ts";
import { authorizeClient, callTool } from "./mcp-client.ts";
import { clearMoments, openDemo } from "./moments.ts";
import { clearSavedPatches, savePatch } from "./saved-patches.ts";
import { clearSongs } from "./songs.ts";

test.use({ locale: "en-US" });

test.beforeEach(async () => {
  await resetLivePatch();
  await openDemo("primo-giro", "en");
  await clearMoments();
  await clearSavedPatches();
  await clearDrafts();
  await clearSongs();
});

// Italian by its letters, or by words that are not English and that the page uses all the time.
const ITALIAN =
  /[àèéìòùÀÈÉÌÒÙ]|(?<![\p{L}-])(?:il|lo|gli|della?|dei|degli|delle|dal|dalla|nel|nella|sul|sulla|una?|che|non|sono|di|per|con|è|questo|questa|ogni|nessun[ao]?|già|qui|apri|chiudi|salva(?:to)?|annulla|elimina|rinomina|sposta|suona|ferma|avvia|ascolta|aggiungi|togli|cerca|carico|nuov[ao]|brano|brani|bozz[ae]|momento|momenti|traccia|tracce|battut[ae]|battit[oi]|scen[ae] salvata|cavo|cavi|pres[ae]|manopol[ae]|ingress[oi]|uscit[ae]|altoparlante|tastiera|modulo|moduli|cartell[ae]|cornice|voci|voce|giudizi[o]?|parole|titolo|nome|livell[oi]|funzioni|aiuto|modifica|visualizza|taglio|frequenza|ampiezza|altezza|durata|valore|onda|rumore|controllo|segnale|errore|accesso|collegati|secondi|minuti|oggi|ieri)(?![\p{L}-])/iu;

/** Every text of the page a person reads or a screen reader speaks. */
async function texts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      // The other language's own name, on the button that switches to it.
      if (!parent || parent.closest("script, style, [lang=it], [role=group][aria-label*='/']"))
        continue;
      if (node.nodeValue?.trim()) found.push(node.nodeValue.trim());
    }
    const spoken = ["aria-label", "aria-description", "aria-valuetext", "title", "placeholder"];
    for (const element of document.querySelectorAll("*"))
      for (const name of [...spoken, "alt"]) {
        const value = element.getAttribute(name);
        if (value && !value.includes("Language / Lingua")) found.push(value);
      }
    return found;
  });
}

async function readsEnglish(page: Page, where: string): Promise<void> {
  const italian = (await texts(page)).filter((text) => ITALIAN.test(text));
  expect.soft([...new Set(italian)], where).toEqual([]);
  await picture(page, where);
}

// PIEZO_SCREENSHOTS=<folder> keeps a picture of every screen at the two widths people use most.
async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.PIEZO_SCREENSHOTS;
  if (!folder) return;
  const size = page.viewportSize();
  for (const width of [1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${folder}/${name.replace(/\W+/g, "-")}-${width}.png` });
  }
  if (size) await page.setViewportSize(size);
}

// A stranger's browser: no login yet.
test.describe("before the login", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the first account and the login read in English", async ({ page }) => {
    await page.route("**/api/auth/first-account", (route) =>
      route.fulfill({ json: { open: true } }),
    );
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Create the account" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await readsEnglish(page, "first account");
    await page.unroute("**/api/auth/first-account");

    await page.goto("/");
    await page.getByLabel("Email").fill(E2E_USER.email);
    await page.getByLabel("Password").fill("not the password");
    await page.getByRole("button", { name: "Log in" }).click();
    // The backend says it, in the language of the page.
    await expect(page.getByRole("alert")).toBeVisible();
    await readsEnglish(page, "login refused");
  });

  test("a language chosen at the login goes to the account and stays", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Italiano" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    await page.reload();
    await page.getByLabel("Email").fill(E2E_USER.email);
    await page.getByLabel("Password").fill(E2E_USER.password);
    const kept = page.waitForResponse(
      (r) => r.url().endsWith("/api/me/preferences") && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Entra" }).click();
    await expect(page.getByRole("button", { name: "Riprendi" })).toBeVisible();
    expect((await kept).request().postDataJSON()).toMatchObject({ language: "it" });

    // Another browser of the same person, set to English, finds the page in Italian.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.getByRole("button", { name: "Riprendi" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
  });
});

test("the language changes from Features, at once, and is found after a reload", async ({
  page,
}) => {
  await page.goto("/patch");
  const menus = page.getByRole("menubar");
  await expect(page.getByRole("heading", { name: "Prism" })).toBeVisible();
  await menus.getByRole("menuitem", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Features…" }).click();
  const kept = page.waitForResponse(
    (r) => r.url().endsWith("/api/me/preferences") && r.request().method() === "PUT",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Italiano" }).click();
  await expect(page.getByRole("dialog", { name: "Funzioni" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  expect((await kept).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  await menus.getByRole("menuitem", { name: "Visualizza" }).click();
  await page.getByRole("menuitem", { name: "Funzioni…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Prism" })).toBeVisible();
});

test("a language chosen before the preferences are here leaves the others as they are", async ({
  page,
}) => {
  const reached: (() => void)[] = [];
  await page.route("**/api/me/preferences", async (route) => {
    if (route.request().method() === "GET") {
      await new Promise<void>((resolve) => reached.push(resolve));
      return route.fulfill({ json: { features: { layers: false } } });
    }
    return route.fulfill({ json: route.request().postDataJSON() });
  });
  await page.goto("/patch");
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Features…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Italiano" }).click();
  await expect(page.getByRole("dialog", { name: "Funzioni" })).toBeVisible();
  const kept = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("preferences"));
  reached.forEach((answer) => answer());
  expect((await kept).postDataJSON()).toEqual({ features: { layers: false }, language: "it" });
});

test("the main menu reads in English, with a library, demos and its dialogs", async ({ page }) => {
  await savePatch("Slow bass");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Open Slow bass" })).toBeVisible();
  await expect(page.getByRole("button", { name: /First loop/ })).toBeVisible();
  await readsEnglish(page, "main menu");
  await page.getByRole("button", { name: "Rename Slow bass" }).click();
  await readsEnglish(page, "main menu, rename");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Delete Slow bass" }).click();
  await readsEnglish(page, "main menu, delete");
});

test("the workspace reads in English: modules, menus, dialogs, Studio", async ({ page }) => {
  // One client with a name of its own: the account keeps those of the other specs.
  await page.route("**/api/oauth/grants", (route) =>
    route.fulfill({
      json: [
        {
          grant_id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
          client_name: "Test client",
          client_id: "test",
          registration: "dcr",
          scopes: ["patch:read", "patch:write"],
          created_at: "2026-12-01T09:05:00Z",
          last_issued_at: "2026-12-02T09:05:00Z",
        },
      ],
    }),
  );
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prism" })).toBeVisible();
  await page.getByRole("button", { name: "Start the audio" }).click();
  const status = page.getByRole("button", { name: /^Audio status: running/ });
  await expect(status).toBeVisible();
  await readsEnglish(page, "workspace");
  await status.click();
  await readsEnglish(page, "audio details");
  await page.keyboard.press("Escape");

  const menus = page.getByRole("menubar");
  for (const name of ["File", "Edit", "View", "Connections", "Help"]) {
    await menus.getByRole("menuitem", { name, exact: true }).click();
    await expect(page.getByRole("menu", { name, exact: true })).toBeVisible();
    await readsEnglish(page, `menu ${name}`);
    await page.keyboard.press("Escape");
  }
  for (const [menu, entry, title] of [
    ["View", "Features…", "Features"],
    ["Connections", "Connected clients…", "Connected clients"],
    ["Help", "Shortcuts and controls", "Shortcuts and controls"],
    ["File", "Save as…", "Save as"],
  ]) {
    await menus.getByRole("menuitem", { name: menu, exact: true }).click();
    await page.getByRole("menuitem", { name: entry }).click();
    // Whatever it opens is named after it: a dialog, a panel of the bar, a region.
    const opened = page
      .getByRole("dialog", { name: title })
      .or(page.getByRole("menu", { name: title }))
      .or(page.getByRole("region", { name: title }));
    await expect(opened).toBeVisible();
    await readsEnglish(page, `dialog ${title}`);
    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);
  }

  await menus.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Layers" }).click();
  await readsEnglish(page, "layers");
  await menus.getByRole("menuitem", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: "Guide" }).click();
  await expect(page.getByRole("button", { name: "Next page" })).toBeVisible();
  await readsEnglish(page, "Studio, guide");
  await page.getByRole("button", { name: "Index" }).click();
  await readsEnglish(page, "Studio, index");
});

test("the canvas menus, scenes, voices and the immersive view read in English", async ({
  page,
}) => {
  await page.goto("/patch");
  const prism = page.locator('.react-flow__node[data-id="prisma-1"]');
  await expect(prism).toBeVisible();
  await page.getByRole("button", { name: "Save scene" }).click();
  await readsEnglish(page, "save scene");
  await page.keyboard.press("Escape");
  await prism.locator("h2").click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Module" })).toBeVisible();
  await readsEnglish(page, "module menu");
  await page.keyboard.press("Escape");
  const canvas = page.locator(".react-flow__pane");
  await canvas.click({ button: "right", position: { x: 900, y: 420 } });
  await expect(page.getByRole("menu", { name: "Add module" })).toBeVisible();
  await readsEnglish(page, "canvas menu");
  await page.getByRole("menuitem", { name: "Voice from the library…" }).click();
  const voices = page.getByRole("dialog", { name: "Voices from the library" });
  await expect(voices.getByRole("button", { name: /Round kick/ })).toBeVisible();
  await readsEnglish(page, "voices");
  await page.keyboard.press("Escape");
  await expect(voices).toHaveCount(0);
  await page.keyboard.press("i");
  await expect(page.locator("[data-revealed]")).toHaveCount(1);
  await readsEnglish(page, "immersive view");
});

test("a moment reads in English from its recording to its judgment", async ({ page }) => {
  await openDemo("voce-semplice", "en");
  await page.goto("/patch");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  for (const key of ["a", "d"]) {
    await page.keyboard.down(key);
    await page.waitForTimeout(200);
    await page.keyboard.up(key);
  }
  await readsEnglish(page, "recording");
  await page.getByRole("button", { name: "Stop recording" }).click();
  const save = page.getByRole("dialog", { name: "Save moment" });
  await save.getByLabel("Title").fill("Two notes");
  await readsEnglish(page, "save moment");
  await save.getByRole("button", { name: "Save moment" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Two notes" })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Main menu" }).click();
  await page.getByRole("button", { name: "Open the moment Two notes" }).click();
  await expect(page.getByLabel("Moment title")).toHaveValue("Two notes");
  const plane = page.getByRole("slider", { name: "Valence and arousal" });
  await plane.scrollIntoViewIfNeeded();
  await plane.click();
  await page.getByRole("button", { name: "Save judgment" }).click();
  await expect(page.getByRole("list", { name: "Judgments" }).getByRole("listitem")).toHaveCount(1);
  await readsEnglish(page, "moment");
});

test("songs and drafts read in English, and an old address still opens them", async ({
  page,
  request,
}) => {
  const token = await authorizeClient(request, page, "English E2E", () =>
    readsEnglish(page, "consent"),
  );
  const { data } = await callTool(request, token, "start_round", {
    title: "Test theme",
    intent: "Short and dark",
    avoid: ["bells"],
  });
  const roundId = (data as { round_id: string }).round_id;
  await callTool(request, token, "create_song", {
    title: "Low",
    tempo_bpm: 120,
    tracks: [],
    round_id: roundId,
    commitments: ["one drone"],
  });
  await page.goto(`/bozze/${roundId}`);
  await expect(page).toHaveURL(new RegExp(`/rounds/${roundId}$`));
  await expect(page.getByRole("heading", { name: "Test theme" })).toBeVisible();
  await readsEnglish(page, "round of drafts");

  await page.goto("/");
  await page.getByRole("button", { name: "New song" }).click();
  // The draft above is a song too.
  await expect(page.getByRole("heading", { name: "Song 2" })).toBeVisible();
  await savePatch("Slow bass");
  await page.getByRole("button", { name: "Add track" }).click();
  await readsEnglish(page, "add track");
  await page.getByRole("dialog").getByRole("button", { name: "Slow bass" }).click();
  const lane = page.getByRole("group", { name: "Track Slow bass" });
  await lane.click({ position: { x: 30, y: 30 } });
  const roll = page.getByRole("region", { name: "Piano roll" });
  await roll.getByRole("button", { name: "C4 at step 1", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await readsEnglish(page, "song");
  const song = new URL(page.url()).pathname.split("/").pop();
  await page.goto(`/brani/${song}`);
  await expect(page).toHaveURL(new RegExp(`/songs/${song}$`));
  await expect(page.getByRole("heading", { name: "Song 2" })).toBeVisible();
});
