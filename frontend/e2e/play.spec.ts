import { expect, test, type Page } from "@playwright/test";

// Peak of the left channel as the level meter draws it.
async function leftLevel(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[aria-label="Livello di uscita"] .bg-signal');
    const match = bar?.style.transform.match(/scaleX\(([^)]+)\)/);
    return match ? Number(match[1]) : 0;
  });
}

test("the computer keyboard plays the engine in the browser", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);

  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect(page.getByText("Latenza")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Filtro ladder" })).toBeVisible();

  await page.waitForTimeout(300);
  expect(await leftLevel(page)).toBeLessThan(0.001);

  await page.keyboard.down("a");
  await expect(page.getByText("Do4", { exact: true })).toBeVisible();
  await expect.poll(() => leftLevel(page), { timeout: 2000 }).toBeGreaterThan(0.05);
  await page.keyboard.up("a");
  await expect.poll(() => leftLevel(page), { timeout: 3000 }).toBeLessThan(0.01);

  await expect(page.getByText("Eventi persi")).toHaveCount(0);
  expect(errors).toEqual([]);
});
