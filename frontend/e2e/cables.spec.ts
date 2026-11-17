import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(async () => {
  await resetLivePatch();
});

const edge = (page: Page, key: string) => page.locator(`.react-flow__edge[data-id="${key}"]`);

// A point on the screen along a cable's rope, `at` from its output (0) to its input (1).
async function pointOnCable(page: Page, key: string, at: number) {
  return edge(page, key)
    .locator(".cable-hit")
    .evaluate((el, at) => {
      const path = el as SVGPathElement;
      const p = path.getPointAtLength(path.getTotalLength() * at);
      const m = path.getScreenCTM();
      if (!m) throw new Error("the cable is not on screen");
      return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
    }, at);
}

// The center of a jack on screen, where a patched cable's plug sits.
async function jack(page: Page, module: string, port: string) {
  const handle = page.locator(
    `.react-flow__handle[data-nodeid="${module}"][data-handleid="${port}"]`,
  );
  const box = await handle.boundingBox();
  if (!box) throw new Error(`jack ${module}.${port} is not on screen`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Presses at one point and lets go at another, in steps, as a hand would.
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

test("a cable's plug is pulled out of its input and plugged into another", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/patch");
  const key = "valvola-1.out>altoparlante-1.right";
  await expect(page.getByRole("heading", { name: "Altoparlante" })).toBeVisible();

  // A new cable from an output, as before.
  await drag(
    page,
    await jack(page, "valvola-1", "out"),
    await jack(page, "altoparlante-1", "right"),
  );
  await expect(edge(page, key)).toHaveCount(1);

  // The patched jack offers its plug: an open hand, a closed one while it is held.
  const right = await jack(page, "altoparlante-1", "right");
  await page.mouse.move(right.x, right.y);
  const grip = edge(page, key).locator(".react-flow__edgeupdater-target");
  expect(await grip.evaluate((el) => getComputedStyle(el).cursor)).toBe("grab");

  // Pulled out onto the empty canvas, the cable follows the hand from its output, in the color
  // of its signal, and is gone once let go.
  const empty = { x: right.x, y: right.y + 260 };
  await page.mouse.down();
  await page.mouse.move(empty.x, empty.y, { steps: 12 });
  const held = page.locator(".react-flow__connectionline .cable-ribbon");
  expect(await held.evaluate((el) => getComputedStyle(el).stroke)).toBe("rgb(255, 210, 63)");
  expect(await held.evaluate((el) => getComputedStyle(el).cursor)).toBe("grabbing");
  // Its rope moved to the line that follows the pointer: the edge draws no cable meanwhile.
  await expect(edge(page, key).locator(".cable")).toHaveCount(0);
  await page.mouse.up();
  await expect(edge(page, key)).toHaveCount(0);
  await expect(page.locator(".react-flow__connectionline .cable")).toHaveCount(0);

  // Undo plugs it back in.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(edge(page, key)).toHaveCount(1);

  // Pulled out and pushed back into its own input, it stays.
  await page.mouse.move(right.x, right.y);
  await page.mouse.down();
  await page.mouse.move(right.x, right.y + 120, { steps: 6 });
  await expect(edge(page, key).locator(".cable")).toHaveCount(0);
  await page.mouse.move(right.x, right.y, { steps: 6 });
  await page.mouse.up();
  await expect(edge(page, key)).toHaveCount(1);

  // Plugged into another input, it moves there in one step: undo puts it back where it was.
  const moved = "valvola-1.out>prisma-1.cutoff_cv";
  await drag(page, right, await jack(page, "prisma-1", "cutoff_cv"));
  await expect(edge(page, key)).toHaveCount(0);
  await expect(edge(page, moved)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(edge(page, moved)).toHaveCount(0);
  await expect(edge(page, key)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(edge(page, moved)).toHaveCount(1);

  // On an input with two cables the plug on top comes out: the last one patched.
  const cv = await jack(page, "prisma-1", "cutoff_cv");
  await drag(page, cv, { x: cv.x, y: cv.y + 260 });
  await expect(edge(page, moved)).toHaveCount(0);
  await expect(edge(page, "respiro-1.out>prisma-1.cutoff_cv")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("a cable is cut by clicking it and pressing Delete", async ({ page }) => {
  await page.goto("/patch");
  const key = "valvola-1.out>altoparlante-1.left";
  await expect(edge(page, key)).toHaveCount(1);
  const { x, y } = await pointOnCable(page, key, 0.5);
  await page.mouse.click(x, y);
  await expect(edge(page, key)).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(edge(page, key)).toHaveCount(0);
});

test("a cable is cut from its menu", async ({ page }) => {
  await page.goto("/patch");
  const key = "valvola-1.out>altoparlante-1.left";
  const { x, y } = await pointOnCable(page, key, 0.5);
  await page.mouse.click(x, y, { button: "right" });
  await page.getByRole("menuitem", { name: "Scollega" }).click();
  await expect(edge(page, key)).toHaveCount(0);
});
