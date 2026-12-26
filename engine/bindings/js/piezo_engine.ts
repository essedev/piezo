// JavaScript host for engine.wasm, shared by the AudioWorklet, the page and the Node tests.
// Erasable TypeScript only: Node runs this file directly, without a build step.
import { UNROLLED_ID, cableKey, soundErrors, type PatchSound, type PortRef } from "./patch.ts";

// What a port carries: audio, a control signal (pitch, envelopes, random values) or a gate
// (gates, triggers, clock ticks). Inputs declare what they expect; any output can still feed
// any input. Cables and jacks take its color.
export type SignalKind = "audio" | "control" | "gate";

export const SIGNAL_KINDS: readonly SignalKind[] = ["audio", "control", "gate"];

export interface PortSpec {
  id: string;
  label: string;
  signal: SignalKind;
}

export interface ParamSpec {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  default: number;
  step: number;
  scale: "linear" | "log";
  options: string[]; // a choice: the name of each value from min up; empty for a number
}

export interface ModuleSpec {
  type: string;
  label: string; // character name, as printed on the device
  id_label?: string; // the name ids of new modules come from, when label is a translation of it
  kind: string; // technical name, in Italian
  jargon: string; // what synth players call it, often English
  family: "sound" | "timbre" | "dynamics" | "space" | "time" | "chance" | "modulation" | "io";
  behavior: "active" | "passive" | "live";
  columns: number; // controls per row; 0 lets the UI decide
  display: "" | "scope" | "spectrum"; // a module the page draws a picture of
  display_size: number; // floats in that picture
  inputs: PortSpec[];
  outputs: PortSpec[];
  params: ParamSpec[];
}

export interface Catalog {
  modules: ModuleSpec[];
  locale?: "en"; // set when the names are the English ones; the engine's own are Italian
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  piezo_init(sampleRate: number): number;
  piezo_catalog_json(): number;
  piezo_add_module(type: number): number;
  piezo_remove_module(module: number): number;
  piezo_connect(src: number, output: number, dst: number, input: number): number;
  piezo_disconnect(src: number, output: number, dst: number, input: number): number;
  piezo_connect_param(
    src: number,
    output: number,
    dst: number,
    param: number,
    amount: number,
  ): number;
  piezo_disconnect_param(src: number, output: number, dst: number, param: number): number;
  piezo_set_amount(src: number, output: number, dst: number, param: number, amount: number): number;
  piezo_set_muted(
    src: number,
    output: number,
    dst: number,
    input: number,
    param: number,
    muted: number,
  ): number;
  piezo_set_probe(module: number, output: number): number;
  piezo_channels(module: number): number;
  piezo_module_output(module: number, output: number): number;
  piezo_block(): number;
  piezo_display(module: number): number;
  piezo_set_analysis(on: number): number;
  piezo_analysis(): number;
  piezo_analysis_size(): number;
  piezo_set_rank(module: number, rank: number): number;
  piezo_commit(): number;
  piezo_note_on(time: number, note: number, velocity: number): number;
  piezo_note_off(time: number, note: number): number;
  piezo_set_param(time: number, module: number, param: number, value: number): number;
  piezo_now(): number;
  piezo_render(frames: number): number;
  piezo_output(channel: number): number;
  piezo_dropped_events(): number;
  piezo_max_render_frames(): number;
}

const STATUS: Record<number, string> = {
  [-1]: "engine not initialized",
  [-2]: "invalid argument",
  [-3]: "event queue full",
  [-4]: "module catalog is inconsistent",
  [-5]: "patch not committed",
};

export class EngineError extends Error {
  readonly code: number;
  constructor(call: string, code: number) {
    super(`${call}: ${STATUS[code] ?? `error ${code}`}`);
    this.code = code;
  }
}

function check(call: string, code: number): number {
  if (code < 0) throw new EngineError(call, code);
  return code;
}

interface PlacedModule {
  slot: number;
  type: string;
  spec: ModuleSpec;
  params: Record<string, number>;
}

// A cable as the engine knows it: input is a parameter index when param is set.
interface PlacedCable {
  src: number;
  output: number;
  dst: number;
  input: number;
  param: boolean;
  amount: number;
  muted: boolean;
}

/**
 * What the user listens to while the patch plays: cables muted by key, and an output played
 * alone in place of the output modules. Never part of the patch, and never of a render.
 */
export interface Listening {
  muted: ReadonlySet<string>;
  probe: PortRef | null;
}

// A note of a moment: when it starts and how long it is held, in seconds; velocity 0 to 1.
export interface MomentNote {
  time_s: number;
  note: number;
  velocity: number;
  duration_s: number;
}

// A parameter change of a moment: when, in seconds, and the knob's new value.
export interface MomentParam {
  time_s: number;
  module: string;
  param: string;
  value: number;
}

// A note event of a moment at its absolute sample, ready for the engine.
export interface MomentEvent {
  sample: number;
  on: boolean;
  note: number;
  velocity: number;
}

// A parameter change of a moment at its absolute sample, ready for the engine.
export interface ParamEvent {
  sample: number;
  module: string;
  param: string;
  value: number;
}

// The engine's internal block: a sequence is pushed block-aligned, so no event is late.
const BLOCK = 32;
const QUEUE_FULL = -3;

// Seconds as a sample index, rounded half up: math.floor(x + 0.5) in bindings/python.
export function framesOf(seconds: number, sampleRate: number): number {
  return Math.floor(seconds * sampleRate + 0.5);
}

// The events of a moment's notes and parameter changes, in the order the engine receives
// them: by sample; at the same sample parameter changes first, then note offs, then note ons
// (a repeated note retriggers, on the new parameter values); then by position in their list.
// moment_events in bindings/python gives the same list.
export function momentEvents(
  notes: MomentNote[],
  sampleRate: number,
  params: MomentParam[] = [],
): (MomentEvent | ParamEvent)[] {
  const keyed: [number, number, number, MomentEvent | ParamEvent][] = [];
  notes.forEach((n, index) => {
    const start = framesOf(n.time_s, sampleRate);
    const end = framesOf(n.time_s + n.duration_s, sampleRate);
    keyed.push([start, 1, index, { sample: start, on: true, note: n.note, velocity: n.velocity }]);
    keyed.push([end, 0, index, { sample: end, on: false, note: n.note, velocity: 0 }]);
  });
  params.forEach((p, index) => {
    const at = framesOf(p.time_s, sampleRate);
    keyed.push([at, -1, index, { sample: at, module: p.module, param: p.param, value: p.value }]);
  });
  keyed.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return keyed.map((k) => k[3]);
}

// The only import engine.wasm needs; memory growth needs no action from the host.
export const ENGINE_IMPORTS = {
  env: { emscripten_notify_memory_growth: () => {} },
};

export class PiezoEngine {
  readonly catalog: Catalog;
  readonly sampleRate: number;
  readonly maxRenderFrames: number;
  private readonly wasm: Exports;
  private modules = new Map<string, PlacedModule>();
  private cables = new Map<string, PlacedCable>();
  private bySlot: (PlacedModule | undefined)[] = [];
  private listening: Listening = { muted: new Set(), probe: null };
  private outputBuffer: ArrayBuffer | null = null;
  private outputs: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];

  constructor(instance: WebAssembly.Instance, sampleRate: number) {
    this.wasm = instance.exports as unknown as Exports;
    this.wasm._initialize();
    this.sampleRate = sampleRate;
    check("piezo_init", this.wasm.piezo_init(sampleRate));
    this.catalog = JSON.parse(this.readCString(this.wasm.piezo_catalog_json())) as Catalog;
    this.maxRenderFrames = this.wasm.piezo_max_render_frames();
  }

  // Synchronous instantiation, for the AudioWorklet constructor. The page thread must use
  // WebAssembly.instantiate(module, ENGINE_IMPORTS) instead: Chrome forbids it there.
  static fromModule(module: WebAssembly.Module, sampleRate: number): PiezoEngine {
    return new PiezoEngine(new WebAssembly.Instance(module, ENGINE_IMPORTS), sampleRate);
  }

  // Starts over from an empty engine (patch, clock, queue) and loads the patch.
  loadPatch(patch: PatchSound): void {
    check("piezo_init", this.wasm.piezo_init(this.sampleRate));
    // A new engine has new output buffers, often at another address in the same memory: views
    // on the old ones would read freed memory.
    this.outputBuffer = null;
    this.modules.clear();
    this.cables.clear();
    this.bySlot = [];
    this.syncPatch(patch);
  }

  // Brings the engine to the given patch with the smallest set of edits: modules that stay
  // keep their state, so the sound does not restart. Parameters land at the current time.
  syncPatch(patch: PatchSound): void {
    // The engine plays an unrolled patch (unroll.ts): an inner module's id has a slash.
    const errors = soundErrors(patch, this.catalog, UNROLLED_ID);
    if (errors.length > 0) throw new Error(`invalid patch: ${errors.join("; ")}`);

    const next = new Map(patch.modules.map((m) => [m.id, m]));
    for (const [id, placed] of this.modules) {
      if (next.get(id)?.type === placed.type) continue;
      check("piezo_remove_module", this.wasm.piezo_remove_module(placed.slot));
      this.modules.delete(id);
      this.bySlot[placed.slot] = undefined;
      // The engine drops the module's cables with it.
      for (const [key, c] of this.cables) {
        if (c.src === placed.slot || c.dst === placed.slot) this.cables.delete(key);
      }
    }
    for (const m of patch.modules) {
      if (this.modules.has(m.id)) continue;
      const type = this.catalog.modules.findIndex((spec) => spec.type === m.type);
      const slot = check("piezo_add_module", this.wasm.piezo_add_module(type));
      const spec = this.catalog.modules[type];
      const params = Object.fromEntries(spec.params.map((p) => [p.id, p.default]));
      const placed = { slot, type: m.type, spec, params };
      this.modules.set(m.id, placed);
      this.bySlot[slot] = placed;
    }

    const wanted = new Map(patch.cables.map((c) => [cableKey(c), c]));
    for (const [key, c] of this.cables) {
      if (wanted.has(key)) continue;
      if (c.param) {
        check(
          "piezo_disconnect_param",
          this.wasm.piezo_disconnect_param(c.src, c.output, c.dst, c.input),
        );
      } else {
        check("piezo_disconnect", this.wasm.piezo_disconnect(c.src, c.output, c.dst, c.input));
      }
      this.cables.delete(key);
    }
    for (const [key, cable] of wanted) {
      const existing = this.cables.get(key);
      if (existing) {
        const amount = cable.amount ?? 1;
        if (existing.param && existing.amount !== amount) {
          check(
            "piezo_set_amount",
            this.wasm.piezo_set_amount(
              existing.src,
              existing.output,
              existing.dst,
              existing.input,
              amount,
            ),
          );
          existing.amount = amount;
        }
        continue;
      }
      const src = this.module(cable.from.module);
      const dst = this.module(cable.to.module);
      const input = dst.spec.inputs.findIndex((p) => p.id === cable.to.port);
      const placed: PlacedCable = {
        src: src.slot,
        output: src.spec.outputs.findIndex((p) => p.id === cable.from.port),
        dst: dst.slot,
        input: input >= 0 ? input : dst.spec.params.findIndex((p) => p.id === cable.to.port),
        param: input < 0,
        amount: cable.amount ?? 1,
        muted: false,
      };
      if (placed.param) {
        check(
          "piezo_connect_param",
          this.wasm.piezo_connect_param(
            placed.src,
            placed.output,
            placed.dst,
            placed.input,
            placed.amount,
          ),
        );
      } else {
        check(
          "piezo_connect",
          this.wasm.piezo_connect(placed.src, placed.output, placed.dst, placed.input),
        );
      }
      this.cables.set(key, placed);
    }
    this.muteCables();

    // Ranks from the sorted ids: the same order the Python host uses.
    [...this.modules.keys()].sort().forEach((id, rank) => {
      check("piezo_set_rank", this.wasm.piezo_set_rank(this.module(id).slot, rank));
    });
    check("piezo_commit", this.wasm.piezo_commit());
    this.placeProbe();

    const now = this.now();
    for (const m of patch.modules) {
      const placed = this.module(m.id);
      placed.spec.params.forEach((p, index) => {
        const value = m.params[p.id] ?? p.default;
        if (value !== placed.params[p.id]) this.setParamAt(now, placed.slot, index, value);
      });
    }
  }

  // Sets what the user listens to (see Listening): cables of the patch take their muted state at
  // once, cables that come later when they are connected; a probe on a module the patch lacks
  // stays off until the module arrives. Commits when a cable changed: not for the audio
  // thread's process(), like syncPatch().
  setListening(listening: Listening): void {
    this.listening = listening;
    if (this.muteCables()) check("piezo_commit", this.wasm.piezo_commit());
    this.placeProbe();
  }

  // Voices a module of the committed patch runs with: how many its cables carry.
  channelsOf(moduleId: string): number {
    return this.wasm.piezo_channels(this.module(moduleId).slot);
  }

  // The last internal block of a module's output, voice by voice: a copy, so the caller may
  // keep it. Allocates: for tests and the page thread, not for the audio thread.
  moduleOutput(moduleId: string, portId: string): Float32Array {
    const placed = this.module(moduleId);
    const output = placed.spec.outputs.findIndex((p) => p.id === portId);
    if (output < 0) throw new Error(`no output "${portId}" on "${moduleId}"`);
    const pointer = this.wasm.piezo_module_output(placed.slot, output);
    const size = this.wasm.piezo_block() * this.wasm.piezo_channels(placed.slot);
    return new Float32Array(this.wasm.memory.buffer, pointer, size).slice();
  }

  // A view on a module's output, by engine slot and output index: its last internal block, the
  // first voice first. Valid until the engine's memory grows (memoryBuffer() changes) or the
  // module goes: allocates a view, so the audio thread keeps it.
  outputView(slot: number, output: number): Float32Array {
    const pointer = this.wasm.piezo_module_output(slot, output);
    return new Float32Array(this.wasm.memory.buffer, pointer, this.wasm.piezo_block());
  }

  // A view on what a display module shows, by engine slot; null for any other module. Valid
  // until the engine's memory grows (memoryBuffer() changes) or the module goes: allocates a
  // view, so the audio thread keeps it and checks memoryBuffer() before each use.
  displayView(slot: number, size: number): Float32Array | null {
    const pointer = this.wasm.piezo_display(slot);
    return pointer ? new Float32Array(this.wasm.memory.buffer, pointer, size) : null;
  }

  // Turns the analysis of the output on or off (engine/src/analysis.h): it costs an FFT every
  // 1024 samples, so it runs only while something shows it.
  setAnalysis(on: boolean): void {
    check("piezo_set_analysis", this.wasm.piezo_set_analysis(on ? 1 : 0));
  }

  // A view on the analysis of the output, laid out as Analysis::Field in analysis.h. Valid
  // until memoryBuffer() changes; allocates a view, so the audio thread keeps it.
  analysisView(): Float32Array {
    return new Float32Array(
      this.wasm.memory.buffer,
      this.wasm.piezo_analysis(),
      this.wasm.piezo_analysis_size(),
    );
  }

  // The buffer of the engine's memory: a new one after it grows, which drops every view.
  memoryBuffer(): ArrayBuffer {
    return this.wasm.memory.buffer;
  }

  // Engine slot of a module of the current patch, for setParamAt().
  slotOf(moduleId: string): number {
    return this.module(moduleId).slot;
  }

  noteOn(time: number, note: number, velocity: number): void {
    check("piezo_note_on", this.wasm.piezo_note_on(time, note, velocity));
  }

  noteOff(time: number, note: number): void {
    check("piezo_note_off", this.wasm.piezo_note_off(time, note));
  }

  setParam(time: number, moduleId: string, paramId: string, value: number): void {
    const target = this.module(moduleId);
    const param = target.spec.params.findIndex((p) => p.id === paramId);
    if (param < 0) throw new Error(`no parameter "${paramId}" on "${moduleId}"`);
    this.setParamAt(time, target.slot, param, value);
  }

  // Allocation-free variant for the audio thread, with a slot from slotOf() and the index of
  // the parameter in the catalog. The value is recorded, so syncPatch() knows what is set.
  setParamAt(time: number, slot: number, param: number, value: number): void {
    check("piezo_set_param", this.wasm.piezo_set_param(time, slot, param, value));
    const placed = this.bySlot[slot];
    if (placed) placed.params[placed.spec.params[param].id] = value;
  }

  now(): number {
    return this.wasm.piezo_now();
  }

  droppedEvents(): number {
    return this.wasm.piezo_dropped_events();
  }

  // Renders frames and returns views on the engine output, valid until the next call.
  // Returns the error code instead of throwing, so the audio thread can stay exception-free.
  render(frames: number): [Float32Array, Float32Array] | number {
    const status = this.wasm.piezo_render(frames);
    if (status < 0) return status;
    const buffer = this.wasm.memory.buffer;
    if (buffer !== this.outputBuffer) {
      const max = this.maxRenderFrames;
      this.outputs = [
        new Float32Array(buffer, this.wasm.piezo_output(0), max),
        new Float32Array(buffer, this.wasm.piezo_output(1), max),
      ];
      this.outputBuffer = buffer;
    }
    return this.outputs;
  }

  // A moment from a fresh engine: the patch, its notes and parameter changes from time 0,
  // durationS long. Events are queued block by block, never after the block that holds them
  // was rendered, so the samples do not depend on the chunking; a full queue is drained by
  // rendering up to the block of the event that did not fit. A parameter change names a module
  // and a parameter of the patch (an Error otherwise) and moves the knob as setParam does.
  // Mirrors render_moment in bindings/python. Allocates: not for the audio thread.
  renderMoment(
    patch: PatchSound,
    notes: MomentNote[],
    durationS: number,
    params: MomentParam[] = [],
  ): [Float32Array, Float32Array] {
    // A render is always the whole patch, whatever the user was listening to.
    this.listening = { muted: new Set(), probe: null };
    this.loadPatch(patch);
    const frames = framesOf(durationS, this.sampleRate);
    const events = momentEvents(notes, this.sampleRate, params).filter((e) => e.sample < frames);
    for (const e of events) if ("module" in e) this.paramIndex(e.module, e.param);
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    const step = Math.floor(this.maxRenderFrames / BLOCK) * BLOCK;
    let start = 0;
    let pending = 0;
    while (start < frames) {
      let end = Math.min(start + step, frames);
      while (pending < events.length && events[pending].sample < end) {
        const e = events[pending];
        let call: string;
        let code: number;
        if ("module" in e) {
          const [slot, index] = this.paramIndex(e.module, e.param);
          call = "piezo_set_param";
          code = this.wasm.piezo_set_param(e.sample, slot, index, e.value);
        } else if (e.on) {
          call = "piezo_note_on";
          code = this.wasm.piezo_note_on(e.sample, e.note, e.velocity);
        } else {
          call = "piezo_note_off";
          code = this.wasm.piezo_note_off(e.sample, e.note);
        }
        if (code === QUEUE_FULL) {
          // Render up to the block of the event that did not fit, then retry it.
          end = Math.floor(e.sample / BLOCK) * BLOCK;
          if (end <= start) throw new EngineError("piezo_note_on", QUEUE_FULL);
          break;
        }
        check(call, code);
        pending++;
      }
      const out = this.render(end - start);
      if (typeof out === "number") throw new EngineError("piezo_render", out);
      left.set(out[0].subarray(0, end - start), start);
      right.set(out[1].subarray(0, end - start), start);
      start = end;
    }
    return [left, right];
  }

  // Brings every placed cable to its muted state; true when one changed.
  private muteCables(): boolean {
    let changed = false;
    for (const [key, c] of this.cables) {
      const muted = this.listening.muted.has(key);
      if (c.muted === muted) continue;
      check(
        "piezo_set_muted",
        this.wasm.piezo_set_muted(c.src, c.output, c.dst, c.input, c.param ? 1 : 0, muted ? 1 : 0),
      );
      c.muted = muted;
      changed = true;
    }
    return changed;
  }

  private placeProbe(): void {
    const probe = this.listening.probe;
    const placed = probe && this.modules.get(probe.module);
    const output = placed ? placed.spec.outputs.findIndex((p) => p.id === probe.port) : -1;
    if (placed && output >= 0) {
      check("piezo_set_probe", this.wasm.piezo_set_probe(placed.slot, output));
    } else {
      check("piezo_set_probe", this.wasm.piezo_set_probe(-1, 0));
    }
  }

  // The slot and parameter index of a module's parameter; an Error when there is none.
  private paramIndex(moduleId: string, paramId: string): [number, number] {
    const placed = this.module(moduleId);
    const index = placed.spec.params.findIndex((p) => p.id === paramId);
    if (index < 0) throw new Error(`no parameter "${paramId}" on "${moduleId}"`);
    return [placed.slot, index];
  }

  private module(id: string): PlacedModule {
    const placed = this.modules.get(id);
    if (!placed) throw new Error(`unknown module "${id}"`);
    return placed;
  }

  private readCString(pointer: number): string {
    const bytes = new Uint8Array(this.wasm.memory.buffer, pointer);
    return decodeUtf8(bytes.subarray(0, bytes.indexOf(0)));
  }
}

// TextDecoder is missing from AudioWorkletGlobalScope, hence a small decoder of our own.
function decodeUtf8(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let code: number;
    let extra: number;
    if (b < 0x80) [code, extra] = [b, 0];
    else if (b >= 0xf0) [code, extra] = [b & 0x07, 3];
    else if (b >= 0xe0) [code, extra] = [b & 0x0f, 2];
    else [code, extra] = [b & 0x1f, 1];
    for (let k = 1; k <= extra; k++) code = (code << 6) | (bytes[i + k] & 0x3f);
    out += String.fromCodePoint(code);
    i += extra + 1;
  }
  return out;
}
