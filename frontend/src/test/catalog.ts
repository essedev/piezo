// The real module catalog, read from the built engine: tests never drift from the engine.
import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine, type Catalog } from "@engine/piezo_engine";

const wasm = readFileSync(new URL("../../../engine/build/engine.wasm", import.meta.url));

export const catalog: Catalog = new PiezoEngine(
  new WebAssembly.Instance(new WebAssembly.Module(wasm), ENGINE_IMPORTS),
  48000,
).catalog;
