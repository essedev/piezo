import { expect, test, type Page } from "@playwright/test";
import { completePatch, putLivePatch, resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

// A clock and a filter: a knob to save in scenes, a clock for the bars.
const patch = {
  schema_version: 4,
  modules: [
    { id: "pendolo-1", type: "clock", params: {} },
    { id: "cristallo-1", type: "osc", params: {} },
    { id: "prisma-1", type: "ladder", params: { cutoff: 600 } },
    { id: "altoparlante-1", type: "output", params: {} },
  ],
  cables: [
    { from: { module: "cristallo-1", port: "out" }, to: { module: "prisma-1", port: "in" } },
    { from: { module: "prisma-1", port: "out" }, to: { module: "altoparlante-1", port: "left" } },
  ],
  layout: {
    modules: {
      "pendolo-1": { x: 0, y: 200 },
      "cristallo-1": { x: 300, y: 200 },
      "prisma-1": { x: 600, y: 200 },
      "altoparlante-1": { x: 900, y: 200 },
    },
  },
};

const cutoff = (page: Page) =>
  page.locator('.react-flow__node[data-id="prisma-1"]').getByRole("slider", { name: "Taglio" });

test("scenes are saved, recalled with a glide, renamed and removed, with undo", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await putLivePatch(completePatch(patch));
  await page.goto("/patch");
  const bar = page.getByRole("toolbar", { name: "Scene" });
  await expect(cutoff(page)).toHaveAttribute("aria-valuenow", "600");

  await bar.getByRole("button", { name: "Salva scena" }).click();
  await page.getByRole("dialog", { name: "Salva scena" }).getByLabel("Nome").fill("Scura");
  await page
    .getByRole("dialog", { name: "Salva scena" })
    .getByRole("button", { name: "Salva" })
    .click();
  const scura = bar.getByRole("button", { name: "Scura" });
  await expect(scura).toHaveAttribute("aria-pressed", "true");

  // The filter opens: the scene is no longer what the knobs are on.
  await cutoff(page).focus();
  for (let i = 0; i < 5; i++) await cutoff(page).press("ArrowUp");
  await expect(cutoff(page)).not.toHaveAttribute("aria-valuenow", "600");
  await expect(scura).toHaveAttribute("aria-pressed", "false");
  const open = await cutoff(page).getAttribute("aria-valuenow");
  expect(Number(open)).toBeGreaterThan(600);
  await bar.getByRole("button", { name: "Salva scena" }).click();
  await page.getByRole("dialog", { name: "Salva scena" }).getByLabel("Nome").fill("Aperta");
  await page
    .getByRole("dialog", { name: "Salva scena" })
    .getByRole("button", { name: "Salva" })
    .click();

  // Recalled with a glide: the patch is on the scene at once, the engine glides there.
  await bar.getByLabel("Scivola").selectOption("4");
  await bar.getByLabel("Battute da").selectOption("pendolo-1");
  await scura.click();
  await expect(cutoff(page)).toHaveAttribute("aria-valuenow", "600");
  await expect(scura).toHaveAttribute("aria-pressed", "true");

  // Undo goes back to the open filter.
  await scura.blur();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cutoff(page)).toHaveAttribute("aria-valuenow", open!);

  await bar.getByRole("button", { name: "Aperta" }).click({ button: "right" });
  await page.getByRole("button", { name: "Rinomina" }).click();
  await page.getByRole("dialog", { name: "Rinomina scena" }).getByLabel("Nome").fill("Luce");
  await page
    .getByRole("dialog", { name: "Rinomina scena" })
    .getByRole("button", { name: "Salva" })
    .click();
  await expect(bar.getByRole("button", { name: "Luce" })).toBeVisible();
  await bar.getByRole("button", { name: "Luce" }).click({ button: "right" });
  await page.getByRole("button", { name: "Elimina" }).click();
  await expect(bar.getByRole("button", { name: "Luce" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
