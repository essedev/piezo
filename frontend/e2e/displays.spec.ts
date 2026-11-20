import { expect, test } from "@playwright/test";
import { completePatch, putLivePatch, resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

// An oscillator into the scope and the spectrum: with the audio on, both draw the signal.
const patch = {
  schema_version: 3,
  modules: [
    { id: "orbita-1", type: "fm", params: { index: 0, level: 0.6 } },
    { id: "oblo-1", type: "scope", params: {} },
    { id: "arcobaleno-1", type: "spectrum", params: {} },
  ],
  cables: [
    { from: { module: "orbita-1", port: "out" }, to: { module: "oblo-1", port: "in" } },
    { from: { module: "orbita-1", port: "out" }, to: { module: "arcobaleno-1", port: "in" } },
  ],
  layout: {
    modules: {
      "orbita-1": { x: 0, y: 0 },
      "oblo-1": { x: 300, y: 0 },
      "arcobaleno-1": { x: 300, y: 340 },
    },
  },
};

// How many pixels of a display's canvas are lit, read back from the page.
function litPixels(page: import("@playwright/test").Page, module: string) {
  return page.locator(`.react-flow__node[data-id="${module}"] canvas`).evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    let lit = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) lit++;
    return lit;
  });
}

test("the scope and the spectrum draw what they receive once the audio runs", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await putLivePatch(completePatch(patch));
  await page.goto("/patch");
  const scope = page.locator('.react-flow__node[data-id="oblo-1"]');
  await expect(scope.getByText("Avvia l'audio per vedere il segnale")).toBeVisible();
  const idle = await litPixels(page, "oblo-1");

  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect(scope.getByText("Avvia l'audio per vedere il segnale")).toBeHidden();
  // The trace adds far more lit pixels than the idle center line.
  await expect.poll(() => litPixels(page, "oblo-1")).toBeGreaterThan(idle + 200);
  await expect.poll(() => litPixels(page, "arcobaleno-1")).toBeGreaterThan(500);
  expect(errors).toEqual([]);
});
