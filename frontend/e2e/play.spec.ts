import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";
import { clearSavedPatches } from "./saved-patches.ts";

test.beforeEach(async () => {
  await resetLivePatch();
  await clearSavedPatches();
});

// Peak of the left channel as the level meter draws it.
async function leftLevel(page: Page): Promise<number> {
  return page.evaluate(() => {
    // The slim meter of the bar is always there while the audio runs; the panel's draws the same.
    const bar = document.querySelector<HTMLElement>('[data-level="left"]');
    const match = bar?.style.transform.match(/scaleX\(([^)]+)\)/);
    return match ? Number(match[1]) : 0;
  });
}

test("the canvas edits the patch the engine plays", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/patch");
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
  // The canvas is there before any audio: the catalog comes from the engine on the page.
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();

  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  // The bar shows only a status dot: the details are in its panel, which Esc closes.
  const status = page.getByRole("button", { name: /^Stato dell'audio: in funzione/ });
  await status.click();
  const panel = page.getByRole("dialog", { name: "Audio" });
  await expect(panel).toContainText("Latenza");
  await expect(panel).toContainText("MIDI");
  await expect(panel.getByRole("group", { name: "Livello di uscita" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(status).toBeFocused();
  await status.click();
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await expect(panel).toHaveCount(0);
  // The Pendulum drives the Music Box: the instrument plays on its own.
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);

  // A cable has the color of the signal it carries, from its output: audio, control or gate.
  const cable = page.locator('.react-flow__edge[data-id="valvola-1.out>altoparlante-1.left"]');
  const ribbon = (key: string) =>
    page
      .locator(`.react-flow__edge[data-id="${key}"] .cable-ribbon`)
      .evaluate((el) => getComputedStyle(el).stroke);
  expect(await ribbon("valvola-1.out>altoparlante-1.left")).toBe("rgb(255, 210, 63)");
  expect(await ribbon("pendolo-1.tick>carillon-1.clock")).toBe("rgb(255, 93, 143)");
  expect(await ribbon("carillon-1.pitch>cristallo-1.pitch")).toBe("rgb(76, 201, 240)");
  await expect(page.getByLabel("Colori dei cavi")).toHaveText(/audio\s*controllo\s*gate/);

  // Cutting the cable to the output silences it while it runs...
  await cable.locator(".react-flow__edge-interaction").dispatchEvent("click");
  await page.keyboard.press("Backspace");
  await expect(cable).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await leftLevel(page)).toBeLessThan(0.001);

  // ...and undo brings it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cable).toHaveCount(1);
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);

  // The computer keyboard plays over the loop.
  await page.keyboard.down("a");
  await expect(page.getByRole("status", { name: "Note suonate" })).toHaveText("Do4");
  await page.keyboard.up("a");

  // Every module explains itself in the study panel: its kind opens it, by mouse or keyboard.
  const kind = page.getByRole("button", { name: "Apri la scheda di Cristallo in Studio" });
  await expect(kind).toHaveText("oscillatore");
  await kind.click();
  const study = page.getByRole("complementary", { name: "Come funziona: Cristallo" });
  await expect(study.getByText("Deriva", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(study).toHaveCount(0);
  await page.getByRole("button", { name: "Apri la scheda di Prisma in Studio" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Come funziona: Prisma" })).toBeVisible();
  await page.keyboard.press("Escape");

  // A module added from the palette survives a reload.
  await page.getByRole("navigation").getByRole("button", { name: "Cristallo" }).click();
  await expect(page.locator('.react-flow__node[data-id="cristallo-2"]')).toBeVisible();
  await page.reload();
  await expect(page.locator('.react-flow__node[data-id="cristallo-2"]')).toBeVisible();

  // Right click belongs to the page: a module menu deletes it, the canvas menu adds one.
  // Cables hang over the devices, so the right click goes to the element itself.
  await page
    .locator('.react-flow__node[data-id="cristallo-2"] header')
    .dispatchEvent("contextmenu");
  await expect(page.getByRole("menuitem", { name: "Studio" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Elimina" }).click();
  await expect(page.locator('.react-flow__node[data-id="cristallo-2"]')).toHaveCount(0);
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  await page.locator(".react-flow__pane").dispatchEvent("contextmenu", {
    clientX: pane.x + 40,
    clientY: pane.y + 40,
  });
  await expect(page.getByRole("menu", { name: "Aggiungi modulo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // Immersive mode stays inside the window, with only the devices and cables at rest.
  await page.keyboard.press("i");
  await expect(page.locator("[data-revealed]")).toHaveAttribute("data-revealed", "false");
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-revealed]")).toHaveCount(0);
  await expect(page.getByRole("menubar")).toBeVisible();

  // A demo replaces the patch: unsaved changes are asked about first, and the change undoes.
  const sequencer = page.locator('.react-flow__node[data-id="carillon-1"]');
  const tune = page.getByRole("slider", { name: "Intonazione" }).first();
  await tune.focus();
  await page.keyboard.press("ArrowUp");
  // Stopping releases the audio; start brings it back with the current patch.
  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);
  await page.getByRole("button", { name: "Ferma l'audio" }).click();
  await expect(page.getByRole("button", { name: "Avvia l'audio" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+o");
  const voce = page.getByRole("button", { name: /Voce semplice/ });
  await expect(voce).toContainText("da suonare");
  await expect(page.getByRole("button", { name: /Primo giro/ })).toContainText("suona da sola");
  await voce.click();
  const unsaved = page.getByRole("dialog", { name: "Modifiche non salvate" });
  await unsaved.getByRole("button", { name: "Non salvare" }).click();
  await expect(page).toHaveURL(/\/patch$/);
  await expect(sequencer).toHaveCount(0);
  const notice = page.getByRole("status").filter({ hasText: "Aperta la demo Voce semplice" });
  await notice.getByRole("button", { name: "Annulla" }).click();
  await expect(sequencer).toHaveCount(1);

  // "Simple voice" again, from the File menu this time.
  await page.getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Menu principale" }).click();
  await page.getByRole("button", { name: /Voce semplice/ }).click();
  await unsaved.getByRole("button", { name: "Non salvare" }).click();

  // "Simple voice" waits for the keyboard.
  await expect(page).toHaveURL(/\/patch$/);
  await expect(page.getByRole("heading", { name: "Respiro" })).toBeVisible();
  await expect(sequencer).toHaveCount(0);
  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect(page.getByRole("button", { name: "Ferma l'audio" })).toBeVisible();
  await page.waitForTimeout(400);
  expect(await leftLevel(page)).toBeLessThan(0.001);
  await page.keyboard.down("a");
  await expect.poll(() => leftLevel(page), { timeout: 2000 }).toBeGreaterThan(0.05);
  await page.keyboard.up("a");

  await expect(page.getByRole("button", { name: /eventi persi/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

// A fake Web MIDI with one input that the test plugs and unplugs, as Chrome reports hot-plug.
function fakeMidi() {
  const inputs = new Map<string, { name: string; state: string; onmidimessage: unknown }>();
  const access = { inputs, outputs: new Map(), sysexEnabled: false, onstatechange: null };
  const changed = () => (access.onstatechange as (() => void) | null)?.();
  Object.defineProperty(navigator, "requestMIDIAccess", {
    configurable: true,
    value: () => Promise.resolve(access),
  });
  Object.assign(window, {
    plugMidi: (name: string) => {
      inputs.set(name, { name, state: "connected", onmidimessage: null });
      changed();
    },
    unplugMidi: (name: string) => {
      inputs.delete(name);
      changed();
    },
  });
}

test("the status dot is green only with a MIDI keyboard connected", async ({ page }) => {
  await page.addInitScript(fakeMidi);
  await page.goto("/patch");
  await page.getByRole("button", { name: "Avvia l'audio" }).click();

  // Running with no MIDI input: amber, and the panel says why.
  const status = page.getByRole("button", { name: /^Stato dell'audio: / });
  const dot = status.locator("span.rounded-full");
  await expect(status).toHaveAccessibleName(
    "Stato dell'audio: in funzione, nessuna tastiera MIDI collegata",
  );
  await expect(dot).toHaveClass(/bg-warn/);
  await status.click();
  const panel = page.getByRole("dialog", { name: "Audio" });
  await expect(panel).toContainText("nessuna tastiera MIDI collegata");

  // A keyboard plugged in while it runs turns it green; unplugged, amber again.
  await page.evaluate(() =>
    (window as unknown as { plugMidi: (n: string) => void }).plugMidi("KeyStep"),
  );
  await expect(status).toHaveAccessibleName("Stato dell'audio: in funzione");
  await expect(dot).toHaveClass(/bg-ok/);
  await expect(panel).toContainText("KeyStep");
  await page.evaluate(() =>
    (window as unknown as { unplugMidi: (n: string) => void }).unplugMidi("KeyStep"),
  );
  await expect(status).toHaveAccessibleName(
    "Stato dell'audio: in funzione, nessuna tastiera MIDI collegata",
  );
  await expect(dot).toHaveClass(/bg-warn/);
});
