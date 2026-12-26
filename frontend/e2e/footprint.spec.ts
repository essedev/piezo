// The backend knows how big every device is and where its jacks are (app/patch/footprint.py):
// arrange and add_module place modules with it. This renders one module of every type, plus
// one with a long id that wraps its subtitle, and compares the page with /api/live/footprints.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine } from "../../engine/bindings/js/piezo_engine.ts";
import { putLivePatch, resetLivePatch } from "./live-patch.ts";

const TOLERANCE = 1; // px, at zoom 1
const LABEL_LINE = 9; // px, one more line in the names of the jacks

// The page's measure is the backend's, or smaller by no more than the slack.
function expectClose(got: number, want: number, slack: number, what: string): void {
  expect(got - want, what).toBeLessThanOrEqual(TOLERANCE);
  expect(want - got, what).toBeLessThanOrEqual(TOLERANCE + slack);
}

interface Port {
  x: number;
  y: number;
}
interface Footprint {
  width: number;
  height: number;
  inputs: Record<string, Port>;
  outputs: Record<string, Port>;
}

// One module of every type in the catalog, spread out so none covers another.
function everyType(): unknown {
  const wasm = readFileSync(new URL("../../engine/build/engine.wasm", import.meta.url));
  const catalog = new PiezoEngine(
    new WebAssembly.Instance(new WebAssembly.Module(wasm), ENGINE_IMPORTS),
    48000,
  ).catalog;
  const specs = catalog.modules.map((spec) => ({ spec, n: "1" }));
  const ladder = catalog.modules.find((spec) => spec.type === "ladder");
  if (ladder) specs.push({ spec: ladder, n: "1234567890" });
  const modules = specs.map(({ spec, n }) => ({
    // Lowercase ASCII, as the page names modules, accents dropped.
    id: `${spec.label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()}-${n}`,
    type: spec.type,
    params: Object.fromEntries(spec.params.map((p) => [p.id, p.default])),
  }));
  const positions = modules.map((m, i) => [m.id, { x: (i % 3) * 700, y: Math.floor(i / 3) * 500 }]);
  return {
    schema_version: 3,
    modules,
    cables: [],
    layout: { modules: Object.fromEntries(positions) },
  };
}

test.beforeEach(resetLivePatch);

// The backend computes one size, from the engine's Italian names, whatever the language of the
// page. A device in English is never larger, so what it arranges never overlaps; it is a label
// line shorter where the English name of a jack fits on one line and the Italian one does not.
for (const [locale, slack] of [
  ["it-IT", 0],
  ["en-US", LABEL_LINE],
] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test("every device is drawn at the footprint the backend computes", async ({ page }) => {
      await putLivePatch(everyType());
      const response = await page.request.get("/api/live/footprints");
      expect(response.ok()).toBe(true);
      const expected = ((await response.json()) as { modules: Record<string, Footprint> }).modules;
      const ids = Object.keys(expected);
      expect(ids.length).toBeGreaterThan(5);

      // The workspace: the main menu is at /.
      await page.goto("/patch");
      for (const id of ids) {
        await expect(page.locator(`.react-flow__node[data-id="${id}"]`)).toBeVisible();
      }

      // Fractional sizes and jack centers in canvas units: screen rects divided by the zoom.
      const rendered = await page.evaluate((moduleIds) => {
        const out: Record<string, { width: number; height: number; ports: Record<string, Port> }> =
          {};
        for (const id of moduleIds) {
          const node = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
          const rect = node.getBoundingClientRect();
          const zoom = rect.width / node.offsetWidth;
          const ports: Record<string, Port> = {};
          // The strip's jacks: a parameter's jack sits on its control, out of the layout.
          const jacks = node.querySelectorAll<HTMLElement>(".react-flow__handle:not(.param-jack)");
          for (const handle of jacks) {
            const r = handle.getBoundingClientRect();
            const side = handle.classList.contains("source") ? "out" : "in";
            ports[`${side}:${handle.dataset.handleid}`] = {
              x: (r.x + r.width / 2 - rect.x) / zoom,
              y: (r.y + r.height / 2 - rect.y) / zoom,
            };
          }
          out[id] = { width: rect.width / zoom, height: rect.height / zoom, ports };
        }
        return out;
      }, ids);

      for (const id of ids) {
        const want = expected[id];
        const got = rendered[id];
        expectClose(got.width, want.width, 0, `${id} width`);
        expectClose(got.height, want.height, slack, `${id} height`);
        const ports = [
          ...Object.entries(want.inputs).map(([port, at]) => [`in:${port}`, at] as const),
          ...Object.entries(want.outputs).map(([port, at]) => [`out:${port}`, at] as const),
        ];
        expect(Object.keys(got.ports).sort(), `${id} jacks`).toEqual(ports.map(([k]) => k).sort());
        for (const [port, at] of ports) {
          expectClose(got.ports[port].x, at.x, 0, `${id} ${port} x`);
          expectClose(got.ports[port].y, at.y, slack, `${id} ${port} y`);
        }
      }
    });
  });
}
