import { expect, test, type Page } from "@playwright/test";
import { completePatch, putLivePatch, resetLivePatch } from "./live-patch.ts";

test.beforeEach(resetLivePatch);

// A Crystal inside a frame, a Prism outside it.
const framed = {
  schema_version: 3,
  modules: [
    { id: "cristallo-1", type: "osc", params: {} },
    { id: "prisma-1", type: "ladder", params: {} },
  ],
  cables: [],
  layout: {
    modules: { "cristallo-1": { x: 40, y: 60 }, "prisma-1": { x: 900, y: 60 } },
    frames: { "cornice-1": { title: "Voce", x: 0, y: 0, width: 400, height: 320 } },
  },
};

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

async function top(page: Page, id: string) {
  return (await node(page, id).boundingBox())!.y;
}

test("a frame is added from the menu, renamed and deleted", async ({ page }) => {
  await page.goto("/patch");
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  // Top right: empty canvas, away from the zoom controls and the minimap.
  await page.mouse.click(pane.x + pane.width - 40, pane.y + 40, { button: "right" });
  await page.getByRole("menuitem", { name: "Cornice" }).click();
  const frame = node(page, "frame:cornice-1");
  await expect(frame.getByRole("heading", { name: "Cornice 1" })).toBeVisible();

  await frame.getByRole("heading", { name: "Cornice 1" }).dblclick();
  const name = frame.getByRole("textbox", { name: "Nome della cornice" });
  await name.fill("Ritmo");
  await name.press("Enter");
  await expect(frame.getByRole("heading", { name: "Ritmo" })).toBeVisible();

  await frame.locator(".frame-title").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Elimina cornice" }).click();
  await expect(frame).toHaveCount(0);
  // The modules stay: only the frame went.
  await expect(page.getByRole("heading", { name: "Prisma" })).toBeVisible();
});

test("dragging a frame carries the modules inside it, in one undo step", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await putLivePatch(completePatch(framed));
  await page.goto("/patch");
  await expect(node(page, "frame:cornice-1")).toBeVisible();
  const crystal = await top(page, "cristallo-1");
  const prism = await top(page, "prisma-1");
  const frame = await top(page, "frame:cornice-1");

  const title = (await node(page, "frame:cornice-1").locator(".frame-title").boundingBox())!;
  await page.mouse.move(title.x + 60, title.y + title.height / 2);
  await page.mouse.down();
  await page.mouse.move(title.x + 60, title.y + title.height / 2 + 120, { steps: 12 });
  await page.mouse.up();

  // Snapped to the grid, both moved down by the same amount; the module outside stayed. The
  // carried module can land a render after the frame: wait until both have settled.
  await expect.poll(() => top(page, "frame:cornice-1")).toBeGreaterThan(frame + 50);
  await expect
    .poll(async () => {
      const moved = (await top(page, "frame:cornice-1")) - frame;
      return (await top(page, "cristallo-1")) - crystal - moved;
    })
    .toBeCloseTo(0, 0);
  expect(await top(page, "prisma-1")).toBeCloseTo(prism, 0);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => top(page, "cristallo-1")).toBeCloseTo(crystal, 0);
  expect(await top(page, "frame:cornice-1")).toBeCloseTo(frame, 0);

  // Selected, it grows from its corner by as much as the hand moves.
  const box = node(page, "frame:cornice-1");
  await box.locator(".frame-title").click();
  const width = (await box.boundingBox())!.width;
  const grip = (await box.locator(".react-flow__resize-control.handle.top.right").boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 80, grip.y + grip.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await box.boundingBox())!.width).toBeGreaterThan(width + 40);
  expect(await top(page, "frame:cornice-1")).toBeCloseTo(frame, 0);
  expect(errors).toEqual([]);
});
