// The backend knows how big every device is and where its jacks are (app/patch/footprint.py):
// arrange and add_module place modules with it. This renders one module of every type, plus
// one with a long id that wraps its subtitle, and compares the page with /api/live/footprints.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine } from "../../engine/bindings/js/piezo_engine.ts";
import { BASE_URL } from "./account.ts";
import { resetLivePatch, sessionCookie } from "./live-patch.ts";

const BACKEND_WS = "ws://127.0.0.1:4691/ws/live";
const TOLERANCE = 1; // px, at zoom 1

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
    id: `${spec.label.toLowerCase()}-${n}`,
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

// Replaces the E2E user's live patch through the socket, as the page would.
async function replaceLivePatch(patch: unknown): Promise<void> {
  const id = crypto.randomUUID();
  const socket = new WebSocket(BACKEND_WS, {
    headers: { Origin: BASE_URL, Cookie: sessionCookie() },
  } as unknown as string[]);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("replace timed out")), 10_000);
      socket.onmessage = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as Record<string, unknown>;
        if (message.type === "snapshot") {
          const ops = [{ op: "replace_patch", patch }];
          socket.send(JSON.stringify({ type: "apply", id, base_version: message.version, ops }));
        } else if (message.type === "change" && message.id === id) {
          clearTimeout(timer);
          resolve();
        } else if (message.type === "reject") {
          clearTimeout(timer);
          reject(new Error(`replace refused: ${String(message.error)}`));
        }
      };
    });
  } finally {
    socket.close();
  }
}

test.beforeEach(resetLivePatch);

test("every device is drawn at the footprint the backend computes", async ({ page }) => {
  await replaceLivePatch(everyType());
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
    const out: Record<string, { width: number; height: number; ports: Record<string, Port> }> = {};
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
    expect(Math.abs(got.width - want.width), `${id} width`).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(got.height - want.height), `${id} height`).toBeLessThanOrEqual(TOLERANCE);
    const ports = [
      ...Object.entries(want.inputs).map(([port, at]) => [`in:${port}`, at] as const),
      ...Object.entries(want.outputs).map(([port, at]) => [`out:${port}`, at] as const),
    ];
    expect(Object.keys(got.ports).sort(), `${id} jacks`).toEqual(ports.map(([k]) => k).sort());
    for (const [port, at] of ports) {
      expect(Math.abs(got.ports[port].x - at.x), `${id} ${port} x`).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(got.ports[port].y - at.y), `${id} ${port} y`).toBeLessThanOrEqual(TOLERANCE);
    }
  }
});
