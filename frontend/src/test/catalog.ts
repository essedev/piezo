// The real module catalog, read from the built engine: tests never drift from the engine.
import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine, type Catalog } from "@engine/piezo_engine";

const wasm = readFileSync(new URL("../../../engine/build/engine.wasm", import.meta.url));

/** The compiled engine, as the page hands it to its worklets. */
export const engineModule = new WebAssembly.Module(wasm);

export const catalog: Catalog = new PiezoEngine(
  new WebAssembly.Instance(engineModule, ENGINE_IMPORTS),
  48000,
).catalog;
