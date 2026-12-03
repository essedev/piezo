import { expect, test, type Page } from "@playwright/test";
import { completePatch, putLivePatch, resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

// A voice: keyboard, oscillator, filter, speaker.
const voice = {
  schema_version: 4,
  modules: [
    { id: "tastiera-1", type: "keyboard", params: {} },
    { id: "cristallo-1", type: "osc", params: {} },
    { id: "prisma-1", type: "ladder", params: {} },
    { id: "altoparlante-1", type: "output", params: {} },
  ],
  cables: [
    { from: { module: "tastiera-1", port: "pitch" }, to: { module: "cristallo-1", port: "pitch" } },
    { from: { module: "cristallo-1", port: "out" }, to: { module: "prisma-1", port: "in" } },
    { from: { module: "prisma-1", port: "out" }, to: { module: "altoparlante-1", port: "left" } },
  ],
  layout: {
    modules: {
      "tastiera-1": { x: 0, y: 0 },
      "cristallo-1": { x: 300, y: 0 },
      "prisma-1": { x: 600, y: 0 },
      "altoparlante-1": { x: 900, y: 0 },
    },
  },
};

// PIEZO_SCREENSHOTS=<folder> keeps a picture of the instance and of its inside.
async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.PIEZO_SCREENSHOTS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
}

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

test("a selection becomes a sub-patch, opened, edited inside, given a knob and undone", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await putLivePatch(completePatch(voice));
  await page.goto("/patch");
  await expect(node(page, "prisma-1")).toBeVisible();

  // A box drawn with Shift around the oscillator and the filter selects both.
  const a = (await node(page, "cristallo-1").boundingBox())!;
  const b = (await node(page, "prisma-1").boundingBox())!;
  await page.keyboard.down("Shift");
  await page.mouse.move(a.x - 20, a.y - 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 20, b.y + b.height + 20, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(node(page, "cristallo-1")).toHaveClass(/selected/);
  await expect(node(page, "prisma-1")).toHaveClass(/selected/);
  // After a box selection the canvas lays a rectangle over the selected modules.
  await page.locator(".react-flow__nodesselection-rect").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Crea sub-patch" }).click();
  const dialog = page.getByRole("dialog", { name: "Crea sub-patch" });
  await expect(dialog).toContainText("I 2 moduli scelti diventano");
  await dialog.getByLabel("Nome").fill("Voce");
  await dialog.getByRole("button", { name: "Crea" }).click();

  const instance = node(page, "voce-1");
  await expect(instance.getByRole("heading", { name: "Voce" })).toBeVisible();
  await expect(node(page, "cristallo-1")).toHaveCount(0);
  await picture(page, "subpatch-istanza");

  await instance.getByRole("heading", { name: "Voce" }).dblclick();
  const path = page.getByRole("navigation", { name: "Percorso" });
  await expect(path).toContainText("Voce");
  await expect(node(page, "cristallo-1")).toBeVisible();
  await expect(node(page, "ingresso-1").getByRole("heading", { name: "Ingresso" })).toBeVisible();
  await expect(node(page, "uscita-1").getByRole("heading", { name: "Uscita" })).toBeVisible();
  await picture(page, "subpatch-dentro");

  // A knob inside becomes a knob of the sub-patch.
  await node(page, "prisma-1").locator(".device-name").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Esponi Taglio" }).click();

  // An edit inside: the module moved, in the definition.
  const before = (await node(page, "prisma-1").boundingBox())!;
  await page.mouse.move(before.x + 40, before.y + 12);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 112, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await node(page, "prisma-1").boundingBox())!.x)
    .toBeGreaterThan(before.x + 50);

  await page.keyboard.press("Escape");
  await expect(path).toHaveCount(0);
  await expect(node(page, "voce-1")).toBeVisible();
  await expect(node(page, "voce-1")).toContainText("Prisma Taglio");

  // Undo the move, the knob, then the creation: the voice is back as it was.
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 400 } });
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(node(page, "voce-1")).not.toContainText("Prisma Taglio");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(node(page, "cristallo-1")).toBeVisible();
  await expect(node(page, "voce-1")).toHaveCount(0);
  expect(errors).toEqual([]);
});
