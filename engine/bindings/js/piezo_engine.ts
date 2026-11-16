// JavaScript host for engine.wasm, shared by the AudioWorklet and the Node tests.
// Erasable TypeScript only: Node runs this file directly, without a build step.

export interface PortSpec {
  id: string;
  label: string;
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
  label: string;
  inputs: PortSpec[];
  outputs: PortSpec[];
  params: ParamSpec[];
}

export interface Catalog {
  modules: ModuleSpec[];
}

// Provisional patch shape for M1; the versioned patch JSON replaces it in M2.
export interface PatchSpec {
  modules: { id: string; type: string; params?: Record<string, number> }[];
  cables: { from: [string, string]; to: [string, string] }[];
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  piezo_init(sampleRate: number): number;
  piezo_catalog_json(): number;
  piezo_add_module(type: number): number;
  piezo_connect(src: number, output: number, dst: number, input: number): number;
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

export interface ParamAddress {
  module: number;
  param: number;
}

// Engine address of a parameter: modules are numbered in patch order, as loadPatch adds them.
// Lets another thread send numeric events without holding the engine.
export function paramAddress(
  catalog: Catalog,
  patch: PatchSpec,
  moduleId: string,
  paramId: string,
): ParamAddress {
  const module = patch.modules.findIndex((m) => m.id === moduleId);
  if (module < 0) throw new Error(`unknown module "${moduleId}"`);
  const spec = catalog.modules.find((m) => m.type === patch.modules[module].type);
  const param = spec ? spec.params.findIndex((p) => p.id === paramId) : -1;
  if (param < 0) throw new Error(`no parameter "${paramId}" on "${moduleId}"`);
  return { module, param };
}

interface PlacedModule {
  index: number;
  spec: ModuleSpec;
}

export class PiezoEngine {
  readonly catalog: Catalog;
  readonly sampleRate: number;
  readonly maxRenderFrames: number;
  private readonly wasm: Exports;
  private modules = new Map<string, PlacedModule>();
  private outputBuffer: ArrayBuffer | null = null;
  private outputs: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];

  // Instantiates synchronously, so it also works inside an AudioWorklet constructor.
  constructor(module: WebAssembly.Module, sampleRate: number) {
    const imports = { env: { emscripten_notify_memory_growth: () => {} } };
    const instance = new WebAssembly.Instance(module, imports);
    this.wasm = instance.exports as unknown as Exports;
    this.wasm._initialize();
    this.sampleRate = sampleRate;
    check("piezo_init", this.wasm.piezo_init(sampleRate));
    this.catalog = JSON.parse(this.readCString(this.wasm.piezo_catalog_json())) as Catalog;
    this.maxRenderFrames = this.wasm.piezo_max_render_frames();
  }

  // Replaces the whole engine state (patch, clock, queue) with the given patch.
  loadPatch(patch: PatchSpec): void {
    check("piezo_init", this.wasm.piezo_init(this.sampleRate));
    this.modules.clear();
    for (const m of patch.modules) {
      const type = this.catalog.modules.findIndex((spec) => spec.type === m.type);
      if (type < 0) throw new Error(`unknown module type "${m.type}"`);
      if (this.modules.has(m.id)) throw new Error(`duplicate module id "${m.id}"`);
      const index = check("piezo_add_module", this.wasm.piezo_add_module(type));
      this.modules.set(m.id, { index, spec: this.catalog.modules[type] });
    }
    for (const cable of patch.cables) {
      const src = this.module(cable.from[0]);
      const dst = this.module(cable.to[0]);
      const output = src.spec.outputs.findIndex((p) => p.id === cable.from[1]);
      const input = dst.spec.inputs.findIndex((p) => p.id === cable.to[1]);
      if (output < 0) throw new Error(`no output "${cable.from[1]}" on "${cable.from[0]}"`);
      if (input < 0) throw new Error(`no input "${cable.to[1]}" on "${cable.to[0]}"`);
      check("piezo_connect", this.wasm.piezo_connect(src.index, output, dst.index, input));
    }
    check("piezo_commit", this.wasm.piezo_commit());
    for (const m of patch.modules) {
      for (const [param, value] of Object.entries(m.params ?? {})) {
        this.setParam(0, m.id, param, value);
      }
    }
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
    this.setParamAt(time, target.index, param, value);
  }

  // Allocation-free variant for the audio thread, with numbers from paramAddress().
  setParamAt(time: number, module: number, param: number, value: number): void {
    check("piezo_set_param", this.wasm.piezo_set_param(time, module, param, value));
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
