import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

// Peak of the left channel as the level meter draws it.
async function leftLevel(page: Page): Promise<number> {
  return page.evaluate(() => {
    // The slim meter of the bar is always there while the audio runs; the panel's draws the same.
    const bar = document.querySelector<HTMLElement>('[data-level="left"]');
    const match = bar?.style.transform.match(/scaleX\(([^)]+)\)/);
    return match ? Number(match[1]) : 0;
  });
}

test("two tabs edit the same live patch, and undo from either", async ({ context }) => {
  const errors: string[] = [];
  const [editor, listener] = [await context.newPage(), await context.newPage()];
  for (const page of [editor, listener]) {
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/patch");
    await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  }

  // The listener plays: the loop reaches its output.
  await listener.getByRole("button", { name: "Avvia l'audio" }).click();
  await expect.poll(() => leftLevel(listener), { timeout: 3000 }).toBeGreaterThan(0.05);

  // The editor cuts the cable to the output: the listener sees it go and hears silence.
  const cable = '.react-flow__edge[data-id="valvola-1.out>altoparlante-1.left"]';
  await editor.locator(cable).locator(".react-flow__edge-interaction").dispatchEvent("click");
  await editor.keyboard.press("Backspace");
  await expect(editor.locator(cable)).toHaveCount(0);
  await expect(listener.locator(cable)).toHaveCount(0);
  await expect.poll(() => leftLevel(listener), { timeout: 3000 }).toBeLessThan(0.001);

  // A knob turned in the editor moves in the listener too.
  const tune = (page: Page) =>
    page.locator('.react-flow__node[data-id="cristallo-1"]').getByRole("slider", {
      name: "Intonazione",
    });
  const before = await tune(listener).getAttribute("aria-valuenow");
  await tune(editor).focus();
  await editor.keyboard.press("ArrowUp");
  await expect(tune(listener)).not.toHaveAttribute("aria-valuenow", before!);

  // Undo from the listener takes back the editor's last change, then the cut cable.
  await listener.keyboard.press("ControlOrMeta+z");
  await expect(tune(editor)).toHaveAttribute("aria-valuenow", before!);
  await expect(tune(listener)).toHaveAttribute("aria-valuenow", before!);
  await listener.keyboard.press("ControlOrMeta+z");
  await expect(editor.locator(cable)).toHaveCount(1);
  await expect(listener.locator(cable)).toHaveCount(1);
  await expect.poll(() => leftLevel(listener), { timeout: 3000 }).toBeGreaterThan(0.05);

  // Redo from the editor cuts it again everywhere.
  await editor.getByRole("menuitem", { name: "Modifica" }).click();
  await editor.getByRole("menuitem", { name: "Ripeti" }).click();
  await expect(listener.locator(cable)).toHaveCount(0);

  // A reload starts from the server's patch, not from this browser.
  await editor.reload();
  await expect(editor.getByRole("heading", { name: "Prisma" })).toBeVisible();
  await expect(editor.locator(cable)).toHaveCount(0);
  expect(errors).toEqual([]);
});
