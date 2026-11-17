import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

test("the immersive view shows only the canvas until something is called up", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  await page.mouse.move(640, 400);
  await page.keyboard.press("i");

  // The first time, one line says how to get out.
  await expect(page.getByRole("status").filter({ hasText: "per uscire" })).toBeVisible();
  const top = page.locator("[data-revealed]");
  await expect(top).toHaveAttribute("data-revealed", "false");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  const minimap = page.locator(".react-flow__minimap");
  await expect(minimap).toHaveCSS("opacity", "0");

  // The top edge calls up the bar, which goes away once the pointer leaves.
  await page.mouse.move(640, 2);
  await expect(top).toHaveAttribute("data-revealed", "true");
  await expect(page.getByRole("button", { name: /Esci dalla vista immersiva/ })).toBeVisible();
  await page.mouse.move(640, 400);
  await expect(top).toHaveAttribute("data-revealed", "false");

  // The bottom right corner calls up minimap and legend.
  await page.mouse.move(1279, 799);
  await expect(minimap).toHaveCSS("opacity", "1");
  await page.mouse.move(400, 300);
  await expect(minimap).toHaveCSS("opacity", "0");

  // "?" shows everything with the shortcuts; Esc closes it, a second Esc leaves.
  await page.keyboard.press("?");
  await expect(page.getByRole("region", { name: "Scorciatoie e comandi" })).toBeVisible();
  await expect(top).toHaveAttribute("data-revealed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Scorciatoie e comandi" })).toHaveCount(0);
  await expect(top).toHaveAttribute("data-revealed", "false");
  await page.keyboard.press("Escape");
  await expect(top).toHaveCount(0);
  await expect(page.getByRole("navigation")).toBeVisible();

  // Seen once, the line does not come back.
  await page.keyboard.press("i");
  await expect(page.getByRole("status").filter({ hasText: "per uscire" })).toHaveCount(0);
  await page.keyboard.press("Escape");
});
