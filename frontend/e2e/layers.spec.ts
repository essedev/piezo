import { expect, test, type Page } from "@playwright/test";
import { completePatch, putLivePatch, resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

// Two drones summed by the Fiume into the Altoparlante: two layers.
const duo = {
  schema_version: 3,
  modules: [
    { id: "cristallo-1", type: "osc", params: {} },
    { id: "cristallo-2", type: "osc", params: {} },
    { id: "fiume-1", type: "mixer", params: {} },
    { id: "altoparlante-1", type: "output", params: {} },
  ],
  cables: [
    { from: { module: "cristallo-1", port: "out" }, to: { module: "fiume-1", port: "in1" } },
    { from: { module: "cristallo-2", port: "out" }, to: { module: "fiume-1", port: "in2" } },
    { from: { module: "fiume-1", port: "left" }, to: { module: "altoparlante-1", port: "left" } },
    { from: { module: "fiume-1", port: "right" }, to: { module: "altoparlante-1", port: "right" } },
  ],
  layout: {
    modules: {
      "cristallo-1": { x: 0, y: 0 },
      "cristallo-2": { x: 0, y: 420 },
      "fiume-1": { x: 400, y: 200 },
      "altoparlante-1": { x: 800, y: 200 },
    },
  },
};

const FIRST = "cristallo-1.out>fiume-1.in1";
const SECOND = "cristallo-2.out>fiume-1.in2";

// Peak of the left channel as the bar's level meter draws it.
async function leftLevel(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-level="S"]');
    const match = bar?.style.transform.match(/scaleX\(([^)]+)\)/);
    return match ? Number(match[1]) : 0;
  });
}

const silenced = (page: Page, key: string) =>
  page.locator(`.react-flow__edge[data-id="${key}"] .cable-silenced`);

test("layers are muted, soloed and heard alone, without touching the patch", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await putLivePatch(completePatch(duo));
  await page.goto("/patch");
  const opened = page.getByLabel("Patch aperta");
  await expect(opened).toBeVisible();
  const before = await opened.getAttribute("title");
  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);

  await page.getByRole("menuitem", { name: "Visualizza" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Livelli" }).click();
  const panel = page.getByRole("region", { name: "Livelli" });
  await expect(panel).toContainText("Cristallo 1");
  await expect(panel).toContainText("Cristallo 2");

  // Both muted: silence, and the bar says why.
  await panel.getByRole("button", { name: "Muto: Cristallo 1" }).click();
  await panel.getByRole("button", { name: "Muto: Cristallo 2" }).click();
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeLessThan(0.01);
  await expect(silenced(page, FIRST)).toHaveCount(1);
  const isolated = page.getByRole("button", { name: "Ascolto isolato" });
  await expect(isolated).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: "Ascolta tutto" }).click();
  await expect(isolated).toHaveCount(0);
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);

  // A solo silences the other layer only.
  await panel.getByRole("button", { name: "Solo: Cristallo 1" }).click();
  await expect(silenced(page, SECOND)).toHaveCount(1);
  await expect(silenced(page, FIRST)).toHaveCount(0);
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);

  // "Listen here" plays one module alone, even a silenced one.
  await page.locator('.react-flow__node[data-id="cristallo-2"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ascolta qui" }).click();
  await expect(panel).toContainText("Senti solo Cristallo 2");
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeGreaterThan(0.05);

  // Listening is not an edit: the patch reads as it did.
  expect(await opened.getAttribute("title")).toBe(before);
  expect(errors).toEqual([]);
});
