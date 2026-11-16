// Renders the shared scenario with the JavaScript host, in chunks of a given size.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PiezoEngine } from "../../bindings/js/piezo_engine.ts";
import type { Patch, PatchSound } from "../../bindings/js/patch.ts";

export const ENGINE_DIR = fileURLToPath(new URL("../../", import.meta.url));

interface ScenarioEvent {
  time: number;
  type: "note_on" | "note_off" | "set_param";
  note?: number;
  velocity?: number;
  module?: string;
  param?: string;
  value?: number;
}

interface Scenario {
  sample_rate: number;
  frames: number;
  patch: Patch;
  events: ScenarioEvent[];
}

export const scenario = JSON.parse(
  readFileSync(new URL("scenario.json", import.meta.url), "utf8"),
) as Scenario;

const wasm = new WebAssembly.Module(readFileSync(`${ENGINE_DIR}build/engine.wasm`));

export interface Rendered {
  left: Float32Array;
  right: Float32Array;
  sha256: string;
}

// Events are all queued up front, at their absolute sample: chunking must not change the audio.
// Optional edits are synced before the final patch, as the canvas does while the user works.
export function renderScenario(chunk: number, edits: PatchSound[] = []): Rendered {
  const engine = PiezoEngine.fromModule(wasm, scenario.sample_rate);
  engine.loadPatch(edits[0] ?? scenario.patch);
  for (const edit of edits.slice(1)) engine.syncPatch(edit);
  if (edits.length > 0) engine.syncPatch(scenario.patch);
  for (const e of scenario.events) {
    if (e.type === "note_on") engine.noteOn(e.time, e.note!, e.velocity!);
    if (e.type === "note_off") engine.noteOff(e.time, e.note!);
    if (e.type === "set_param") engine.setParam(e.time, e.module!, e.param!, e.value!);
  }
  const left = new Float32Array(scenario.frames);
  const right = new Float32Array(scenario.frames);
  for (let start = 0; start < scenario.frames; start += chunk) {
    const frames = Math.min(chunk, scenario.frames - start);
    const out = engine.render(frames);
    if (typeof out === "number") throw new Error(`render failed with ${out}`);
    left.set(out[0].subarray(0, frames), start);
    right.set(out[1].subarray(0, frames), start);
  }
  return { left, right, sha256: hashChannels(left, right) };
}

// Hash of the left channel bytes followed by the right ones: the Python side does the same.
export function hashChannels(left: Float32Array, right: Float32Array): string {
  const hash = createHash("sha256");
  hash.update(new Uint8Array(left.buffer, left.byteOffset, left.byteLength));
  hash.update(new Uint8Array(right.buffer, right.byteOffset, right.byteLength));
  return hash.digest("hex");
}
