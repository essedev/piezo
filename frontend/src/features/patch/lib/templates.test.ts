import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENGINE_IMPORTS, PiezoEngine } from "@engine/piezo_engine";
import { catalog } from "../../../test/catalog";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import { TEMPLATES, templatePatch, type Template } from "./templates";

const wasm = new WebAssembly.Module(
  readFileSync(new URL("../../../../../engine/build/engine.wasm", import.meta.url)),
);
const SECONDS = 3;

// Peak of the left channel over a few seconds, with an optional note held from the start.
function peak(template: Template, held?: number): number {
  const engine = new PiezoEngine(new WebAssembly.Instance(wasm, ENGINE_IMPORTS), 48000);
  engine.loadPatch(templatePatch(template, catalog));
  if (held !== undefined) engine.noteOn(0, held, 0.8);
  let max = 0;
  for (let i = 0; i < (SECONDS * 48000) / 128; i++) {
    const out = engine.render(128);
    if (typeof out === "number") throw new Error(`render failed with ${out}`);
    for (let s = 0; s < 128; s++) max = Math.max(max, Math.abs(out[0][s]));
  }
  return max;
}

describe("templates", () => {
  it("are listed in manifest order, the first one being the default", () => {
    expect(TEMPLATES.map((t) => t.id)[0]).toBe("primo-giro");
  });

  it("are every demo file in the shared directory, each once", () => {
    const dir = new URL("../../../../../patches/demos/", import.meta.url);
    const ids = readdirSync(dir)
      .filter((name) => name.endsWith(".json") && name !== "manifest.json")
      .map((name) => name.replace(/\.json$/, ""));
    expect([...TEMPLATES.map((t) => t.id)].sort()).toEqual(ids.sort());
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))("%s is a valid patch", (_name, template) => {
    const patch = templatePatch(template, catalog);
    // Every module has a position written in the file, not a fallback.
    const layout = (template.patch as { layout: { modules: Record<string, unknown> } }).layout;
    for (const m of patch.modules) expect(layout.modules[m.id], m.id).toBeDefined();
    expect(template.description.en.length).toBeGreaterThan(20);
    expect(template.description.it.length).toBeGreaterThan(20);
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))(
    "%s sounds as its tag says",
    (_name, template) => {
      if (movesOnItsOwn(templatePatch(template, catalog), catalog)) {
        expect(peak(template)).toBeGreaterThan(0.05);
      } else {
        expect(peak(template)).toBeLessThan(0.001);
        expect(peak(template, 60)).toBeGreaterThan(0.05);
      }
    },
  );
});
