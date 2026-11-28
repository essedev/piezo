import { expect, test } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

test("in the immersive view the screensaver starts after a minute still, the pointer ends it", async ({
  page,
}) => {
  // WebGL in software on a two-core runner: the scene alone can take most of the default 30 s,
  // a cost of the runner, not of the page (on a machine with a GPU the test takes a second).
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A minute of stillness without waiting for it.
  await page.clock.install();
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  const saver = page.getByRole("img", { name: "Salvaschermo" });

  // Off by default: a minute in the immersive view with audio shows nothing.
  await page.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect(page.getByRole("button", { name: /^Stato dell'audio: in funzione/ })).toBeVisible();
  await page.keyboard.press("i");
  await page.clock.fastForward(61_000);
  await expect(saver).toHaveCount(0);

  // On from Visualizza, next to the immersive view.
  await page.keyboard.press("i");
  const bar = page.getByRole("menubar");
  await bar.getByRole("menuitem", { name: "Visualizza" }).click();
  const view = page.getByRole("menu", { name: "Visualizza" });
  await view.getByRole("menuitemcheckbox", { name: "Salvaschermo" }).click();
  await page.keyboard.press("i");
  await page.mouse.move(400, 400);
  await page.clock.fastForward(30_000);
  await expect(saver).toHaveCount(0);
  await page.clock.fastForward(31_000);
  await expect(saver).toBeVisible();
  // A few frames of the scene, enough to compile its shaders and draw: on a runner without a
  // GPU WebGL renders in software, and seconds of frames outlast the test's timeout.
  await page.clock.runFor(300);

  // A note played on the computer keyboard does not end it.
  await page.keyboard.press("a");
  await expect(saver).toBeVisible();
  // Esc ends it and leaves the immersive view on.
  await page.keyboard.press("Escape");
  await expect(saver).toHaveCount(0);
  // The immersive layout, the one with a bar that hides, is still there.
  await expect(page.locator("[data-revealed]")).toHaveCount(1);

  // A minute later it is back, and the pointer ends it.
  await page.clock.fastForward(61_000);
  await expect(saver).toBeVisible();
  await page.mouse.move(420, 420);
  await expect(saver).toHaveCount(0);
  expect(errors).toEqual([]);
});
