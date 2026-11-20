import { expect, test, type Page } from "@playwright/test";
import { resetLivePatch } from "./live-patch.ts";

test.beforeEach(async () => {
  await resetLivePatch();
});

// The center of a jack on screen. A parameter's jack is out of sight until a cable comes, so
// its place is read from the layout rather than from what Playwright can see.
async function jack(page: Page, module: string, port: string) {
  return page
    .locator(`.react-flow__handle[data-nodeid="${module}"][data-handleid="${port}"]`)
    .evaluate((el) => {
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
}

test("a cable into a parameter moves its knob, by a depth set on the cable", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  const key = "respiro-1.out>prisma-1.resonance";
  const paramJack = page.locator(
    '.react-flow__handle[data-nodeid="prisma-1"][data-handleid="resonance"]',
  );
  await expect(paramJack).toBeHidden();

  // While a cable is drawn the parameters' jacks show, and one takes it.
  const from = await jack(page, "respiro-1", "out");
  const to = await jack(page, "prisma-1", "resonance");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await expect(paramJack).toBeVisible();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();

  const cable = page.locator(`.react-flow__edge[data-id="${key}"]`);
  await expect(cable).toHaveCount(1);
  await expect(paramJack).toBeVisible();
  const depth = cable.getByRole("slider", { name: "Profondità della modulazione" });
  await expect(depth).toHaveAttribute("aria-valuetext", "+0.25");
  const prisma = page.locator('.react-flow__node[data-id="prisma-1"]');
  await expect(prisma.locator(".knob-mod")).toHaveCount(1);

  // Dragged up a quarter of its scale, the depth doubles; the whole drag is one undo step.
  const box = await depth.boundingBox();
  if (!box) throw new Error("the depth is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 50, { steps: 10 });
  await page.mouse.up();
  await expect(depth).toHaveAttribute("aria-valuetext", "+0.5");
  await expect(cable).not.toHaveClass(/selected/);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(depth).toHaveAttribute("aria-valuetext", "+0.25");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cable).toHaveCount(0);
  await expect(prisma.locator(".knob-mod")).toHaveCount(0);
  expect(errors).toEqual([]);
});
