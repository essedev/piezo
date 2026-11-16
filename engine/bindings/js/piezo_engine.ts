// JavaScript host for engine.wasm, shared by the AudioWorklet, the page and the Node tests.
// Erasable TypeScript only: Node runs this file directly, without a build step.
import { cableKey, soundErrors, type PatchSound } from "./patch.ts";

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
}

export interface ModuleSpec {
  type: string;
  label: string; // character name, as printed on the device
  kind: string; // technical name, in Italian
  jargon: string; // what synth players call it, often English
  family: "sound" | "timbre" | "dynamics" | "time" | "chance" | "io";
  behavior: "active" | "passive" | "live";
  columns: number; // controls per row; 0 lets the UI decide
  inputs: PortSpec[];
  outputs: PortSpec[];
  params: ParamSpec[];
}

export interface Catalog {
  modules: ModuleSpec[];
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

interface PlacedCable {
  src: number;
  output: number;
  dst: number;
  input: number;
}

// The only import engine.wasm needs; memory growth needs no action from the host.
export const ENGINE_IMPORTS = { env: { emscripten_notify_memory_growth: () => {} } };

export class PiezoEngine {
  readonly catalog: Catalog;
  readonly sampleRate: number;
  readonly maxRenderFrames: number;
  private readonly wasm: Exports;
  private modules = new Map<string, PlacedModule>();
  private cables = new Map<string, PlacedCable>();
  private bySlot: (PlacedModule | undefined)[] = [];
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
    this.modules.clear();
    this.cables.clear();
    this.bySlot = [];
    this.syncPatch(patch);
  }

  // Brings the engine to the given patch with the smallest set of edits: modules that stay
  // keep their state, so the sound does not restart. Parameters land at the current time.
  syncPatch(patch: PatchSound): void {
    const errors = soundErrors(patch, this.catalog);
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
      check("piezo_disconnect", this.wasm.piezo_disconnect(c.src, c.output, c.dst, c.input));
      this.cables.delete(key);
    }
    for (const [key, cable] of wanted) {
      if (this.cables.has(key)) continue;
      const src = this.module(cable.from.module);
      const dst = this.module(cable.to.module);
      const placed = {
        src: src.slot,
        output: src.spec.outputs.findIndex((p) => p.id === cable.from.port),
        dst: dst.slot,
        input: dst.spec.inputs.findIndex((p) => p.id === cable.to.port),
      };
      check(
        "piezo_connect",
        this.wasm.piezo_connect(placed.src, placed.output, placed.dst, placed.input),
      );
      this.cables.set(key, placed);
    }

    // Ranks from the sorted ids: the same order the Python host uses.
    [...this.modules.keys()].sort().forEach((id, rank) => {
      check("piezo_set_rank", this.wasm.piezo_set_rank(this.module(id).slot, rank));
    });
    check("piezo_commit", this.wasm.piezo_commit());

    const now = this.now();
    for (const m of patch.modules) {
      const placed = this.module(m.id);
      placed.spec.params.forEach((p, index) => {
        const value = m.params[p.id] ?? p.default;
        if (value !== placed.params[p.id]) this.setParamAt(now, placed.slot, index, value);
      });
    }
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
