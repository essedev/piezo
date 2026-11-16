import { expect, test, type Page } from "@playwright/test";

// Peak of the left channel as the level meter draws it.
async function leftLevel(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(
      '[aria-label="Livello di uscita"] [data-level="S"]',
    );
    const match = bar?.style.transform.match(/scaleX\(([^)]+)\)/);
    return match ? Number(match[1]) : 0;
  });
}

async function playsWhenKeyed(page: Page): Promise<void> {
  await page.keyboard.down("a");
  await expect.poll(() => leftLevel(page), { timeout: 2000 }).toBeGreaterThan(0.05);
  await page.keyboard.up("a");
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeLessThan(0.01);
}

test("the canvas edits the patch the engine plays", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
  // The canvas is there before any audio: the catalog comes from the engine on the page.
  await expect(page.getByRole("heading", { name: "Filtro ladder" })).toBeVisible();

  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect(page.getByText("Latenza")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await leftLevel(page)).toBeLessThan(0.001);
  await playsWhenKeyed(page);

  // Cutting the cable to the output silences the instrument while it runs...
  const cable = page.locator('.react-flow__edge[data-id="vca.out>output.left"]');
  await cable.locator(".react-flow__edge-interaction").dispatchEvent("click");
  await page.keyboard.press("Backspace");
  await expect(cable).toHaveCount(0);
  await page.keyboard.down("a");
  await page.waitForTimeout(400);
  expect(await leftLevel(page)).toBeLessThan(0.001);
  await page.keyboard.up("a");

  // ...and undo brings it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cable).toHaveCount(1);
  await playsWhenKeyed(page);

  // A module added from the palette survives a reload.
  await page.getByRole("button", { name: "Oscillatore" }).click();
  await expect(page.getByText("osc-2", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("osc-2", { exact: true })).toBeVisible();

  await expect(page.getByText("Eventi persi")).toHaveCount(0);
  expect(errors).toEqual([]);
});
