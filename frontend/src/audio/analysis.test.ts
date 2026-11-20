import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENGINE_IMPORTS, PiezoEngine } from "@engine/piezo_engine";
import { ANALYSIS } from "./analysis";

const wasm = readFileSync(new URL("../../../engine/build/engine.wasm", import.meta.url));

describe("analysis layout", () => {
  it("has the size the engine writes", () => {
    const engine = new PiezoEngine(
      new WebAssembly.Instance(new WebAssembly.Module(wasm), ENGINE_IMPORTS),
      48000,
    );
    expect(engine.analysisView().length).toBe(ANALYSIS.size);
  });
});
