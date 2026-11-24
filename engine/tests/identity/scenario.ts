// Renders the shared scenario with the JavaScript host, in chunks of a given size.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PiezoEngine, type MomentNote, type MomentParam } from "../../bindings/js/piezo_engine.ts";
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
// The engine comes back too, to ask it about the patch after the render.
export function renderScenario(
  chunk: number,
  edits: PatchSound[] = [],
  patch: PatchSound = scenario.patch,
): Rendered & { engine: PiezoEngine } {
  const engine = PiezoEngine.fromModule(wasm, scenario.sample_rate);
  engine.loadPatch(edits[0] ?? patch);
  for (const edit of edits.slice(1)) engine.syncPatch(edit);
  if (edits.length > 0) engine.syncPatch(patch);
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
  return { left, right, sha256: hashChannels(left, right), engine };
}

// Hash of the left channel bytes followed by the right ones: the Python side does the same.
export function hashChannels(left: Float32Array, right: Float32Array): string {
  const hash = createHash("sha256");
  hash.update(new Uint8Array(left.buffer, left.byteOffset, left.byteLength));
  hash.update(new Uint8Array(right.buffer, right.byteOffset, right.byteLength));
  return hash.digest("hex");
}

interface MomentCase {
  sample_rate: number;
  duration_s: number;
  patch: Patch;
  notes: MomentNote[];
  burst: {
    start_s: number;
    step_s: number;
    count: number;
    first_note: number;
    span: number;
    velocity: number;
    duration_s: number;
  };
  params: MomentParam[];
  ramp: {
    module: string;
    param: string;
    start_s: number;
    step_s: number;
    count: number;
    from: number;
    to: number;
  };
}

export const momentCase = JSON.parse(
  readFileSync(new URL("moment.json", import.meta.url), "utf8"),
) as MomentCase;

// The notes of the moment case, its burst spelled out as test_identity.py does.
export function momentNotes(): MomentNote[] {
  const { burst } = momentCase;
  const notes = [...momentCase.notes];
  for (let i = 0; i < burst.count; i++) {
    notes.push({
      time_s: burst.start_s + i * burst.step_s,
      note: burst.first_note + (i % burst.span),
      velocity: burst.velocity,
      duration_s: burst.duration_s,
    });
  }
  return notes;
}

// The parameter changes of the moment case, its ramp spelled out as test_identity.py does.
export function momentParams(): MomentParam[] {
  const { ramp } = momentCase;
  const params = [...momentCase.params];
  for (let i = 0; i < ramp.count; i++) {
    params.push({
      time_s: ramp.start_s + i * ramp.step_s,
      module: ramp.module,
      param: ramp.param,
      value: ramp.from + ((ramp.to - ramp.from) * i) / ramp.count,
    });
  }
  return params;
}

// The moment case rendered through renderMoment, the way the backend renders a moment.
// Pass an engine to render on one that already rendered: it must start over all the same.
export function renderMomentCase(
  engine = PiezoEngine.fromModule(wasm, momentCase.sample_rate),
): Rendered {
  const [left, right] = engine.renderMoment(
    momentCase.patch,
    momentNotes(),
    momentCase.duration_s,
    momentParams(),
  );
  return { left, right, sha256: hashChannels(left, right) };
}

/** A fresh engine at the moment case's sample rate. */
export function momentEngine(): PiezoEngine {
  return PiezoEngine.fromModule(wasm, momentCase.sample_rate);
}
