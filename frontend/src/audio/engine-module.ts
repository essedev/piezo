// Compiles engine.wasm once on the page thread: the catalog is read here, so the canvas works
// before audio starts, and the same compiled module is handed to the worklet later.
import { say } from "@engine/locale";
import { ENGINE_IMPORTS, PiezoEngine, type Catalog } from "@engine/piezo_engine";

export interface EngineModule {
  wasm: WebAssembly.Module;
  catalog: Catalog;
}

export async function loadEngineModule(): Promise<EngineModule> {
  const response = await fetch("/engine.wasm");
  if (!response.ok)
    throw new Error(
      say(
        `engine.wasm not found (${response.status}): run make engine`,
        `engine.wasm non trovato (${response.status}): lancia make engine`,
      ),
    );
  const wasm = await WebAssembly.compileStreaming(response);
  const instance = await WebAssembly.instantiate(wasm, ENGINE_IMPORTS);
  return { wasm, catalog: new PiezoEngine(instance, 48000).catalog };
}
