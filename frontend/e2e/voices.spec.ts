import { expect, test, type Page } from "@playwright/test";
import { BASE_URL } from "./account.ts";
import { completePatch, putLivePatch, resetLivePatch, sessionCookie } from "./live-patch.ts";
import { clearSavedPatches } from "./saved-patches.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
});

const BACKEND = "http://127.0.0.1:4691";

// A voice: an oscillator heard through an Outlet.
const pad = {
  schema_version: 4,
  modules: [
    { id: "cristallo-1", type: "osc", params: { shape: 0.2 } },
    { id: "uscita", type: "outlet", params: {}, label: "Uscita" },
  ],
  cables: [{ from: { module: "cristallo-1", port: "out" }, to: { module: "uscita", port: "in" } }],
  layout: { modules: { "cristallo-1": { x: 0, y: 0 }, uscita: { x: 300, y: 0 } } },
};

// The patch the voice goes in: a speaker, nothing else.
const speaker = {
  schema_version: 4,
  modules: [{ id: "altoparlante-1", type: "output", params: {} }],
  cables: [],
  layout: { modules: { "altoparlante-1": { x: 900, y: 300 } } },
};

async function saveVoice(name: string, graph: unknown): Promise<void> {
  const saved = await fetch(`${BACKEND}/api/patches`, {
    method: "POST",
    headers: { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" },
    body: JSON.stringify({ name, graph: completePatch(graph) }),
  });
  if (!saved.ok) throw new Error(`voice ${name} not saved: ${saved.status}`);
}

// PIEZO_SCREENSHOTS=<folder> keeps a picture of the library of voices.
async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.PIEZO_SCREENSHOTS;
  if (!folder) return;
  // The dialog fades in: the picture waits for it.
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${folder}/${name}.png` });
}

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

async function insertFromPane(page: Page, name: string, x: number): Promise<void> {
  await page.locator(".react-flow__pane").click({ button: "right", position: { x, y: 120 } });
  await page.getByRole("menuitem", { name: "Voce dalla libreria…" }).click();
  const dialog = page.getByRole("dialog", { name: "Voci dalla libreria" });
  await dialog.getByRole("button", { name: new RegExp(name) }).click();
  await expect(dialog).toHaveCount(0);
}

test("a voice goes in the patch, is brought up to date and a sub-patch is saved as a voice", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await saveVoice("Pad", pad);
  await putLivePatch(completePatch(speaker));
  await page.goto("/patch");
  await expect(node(page, "altoparlante-1")).toBeVisible();

  // The library lists the voice with its taste; two inserts share one copy.
  await page.locator(".react-flow__pane").click({ button: "right", position: { x: 200, y: 120 } });
  await page.getByRole("menuitem", { name: "Voce dalla libreria…" }).click();
  const dialog = page.getByRole("dialog", { name: "Voci dalla libreria" });
  await expect(dialog).toContainText("Mai giudicata");
  await expect(dialog).toContainText("0 ingressi, 1 uscita, 0 manopole");
  await picture(page, "voci-libreria");
  await dialog.getByRole("button", { name: /Pad/ }).click();
  await expect(node(page, "pad-1").getByRole("heading", { name: "Pad" })).toBeVisible();
  await insertFromPane(page, "Pad", 500);
  await expect(node(page, "pad-2")).toBeVisible();

  // A change inside the copy, then "Update from the library" brings back the saved voice.
  await node(page, "pad-1").getByRole("heading", { name: "Pad" }).dblclick();
  const shape = node(page, "cristallo-1").getByRole("slider", { name: "Forma" });
  await expect(shape).toHaveAttribute("aria-valuenow", "0.2");
  await shape.focus();
  await page.keyboard.press("ArrowUp");
  await expect(shape).not.toHaveAttribute("aria-valuenow", "0.2");
  await page.keyboard.press("Escape");
  await node(page, "pad-1").getByRole("heading", { name: "Pad" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Aggiorna dalla libreria" }).click();
  const refresh = page.getByRole("dialog", { name: "Aggiorna dalla libreria" });
  await expect(refresh).toContainText("cambiano tutte le sue istanze");
  await refresh.getByRole("button", { name: "Aggiorna" }).click();
  await expect(refresh).toHaveCount(0);
  await node(page, "pad-2").getByRole("heading", { name: "Pad" }).dblclick();
  await expect(node(page, "cristallo-1").getByRole("slider", { name: "Forma" })).toHaveAttribute(
    "aria-valuenow",
    "0.2",
  );
  await page.keyboard.press("Escape");

  // The copy saved as a voice of its own: the library has both.
  await node(page, "pad-1").getByRole("heading", { name: "Pad" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Salva come voce" }).click();
  const save = page.getByRole("dialog", { name: "Salva come voce" });
  await save.getByLabel("Nome").fill("Pad mio");
  await save.getByRole("button", { name: "Salva" }).click();
  await expect(save).toHaveCount(0);
  await page.locator(".react-flow__pane").click({ button: "right", position: { x: 200, y: 400 } });
  await page.getByRole("menuitem", { name: "Voce dalla libreria…" }).click();
  const library = page.getByRole("dialog", { name: "Voci dalla libreria" });
  await expect(library.getByRole("button", { name: /Pad mio/ })).toBeVisible();
  await expect(library.getByRole("button", { name: /^Pad\b/ })).toHaveCount(2);
  await library.getByRole("button", { name: "Chiudi" }).click();
  expect(errors).toEqual([]);
});
