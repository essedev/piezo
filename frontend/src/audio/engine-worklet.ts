// AudioWorklet processor: hosts engine.wasm on the audio thread. The graph lives in the
// engine; this file only moves events in and samples out, without allocating in process().
import { PiezoEngine } from "@engine/piezo_engine";
import type { PatchSound, PortRef } from "@engine/patch";
import { ANALYSIS } from "./analysis";
import { displaySlots } from "./displays";
import { EventKind, EventRingReader, Telemetry, telemetryViews } from "./event-ring";
import { KnobMotion, type GlideMove } from "./knob-motion";

// AudioWorkletGlobalScope is not in the TypeScript DOM lib.
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface ProcessorOptions {
  wasm: WebAssembly.Module;
  patch: PatchSound;
  generation: number;
  events: SharedArrayBuffer;
  telemetry: SharedArrayBuffer;
  displays: SharedArrayBuffer;
  analysis: SharedArrayBuffer;
}

// Structural edits travel as messages (rare, may allocate); parameters and notes on the ring.
export type ToProcessor =
  | { type: "patch"; generation: number; patch: PatchSound }
  // The screensaver shows the analysis of the output: on while it does, off otherwise.
  | { type: "analysis"; on: boolean }
  // What the user isolates while listening: muted cable keys and an output played alone.
  | { type: "listen"; muted: string[]; probe: PortRef | null }
  // A scene recalled over some time: knobs that glide (by module index in the patch of the
  // generation), and choices that switch on the next bar of the tempo's clock, or at the end.
  | {
      type: "glide";
      generation: number;
      frames: number;
      moves: GlideMove[];
      switches: { index: number; param: number; value: number }[];
    }
  // The clock whose bars a recall waits for (its index in the patch of the generation), and
  // how many of its pulses make a bar; index -1 for none.
  | { type: "tempo"; generation: number; index: number; pulsesPerBar: number };

export type FromProcessor = { type: "ready" } | { type: "error"; message: string };

const PEAK_DECAY = 0.95; // per 128-frame block: about 60 ms to fall by half

class EngineProcessor extends AudioWorkletProcessor {
  private engine: PiezoEngine | null = null;
  private generation = -1;
  // Engine slot of each module, by its index in the patch of the current generation.
  private slots: number[] = [];
  private readonly events: EventRingReader;
  private readonly event = new Float64Array(5);
  private readonly peaks: Float32Array;
  private readonly counters: Int32Array;
  private views: [Float32Array, Float32Array] | null = null;
  private source: [Float32Array, Float32Array] | null = null;
  private failed = false;
  // The display modules: engine slot, size and place in the shared buffer, and a view on what
  // they show, rebuilt when the patch changes or the engine's memory grows.
  private readonly displays: Float32Array;
  private displaySlots: { slot: number; size: number; offset: number }[] = [];
  private displayViews: (Float32Array | null)[] = [];
  private displayMemory: ArrayBuffer | null = null;
  private readonly analysis: Float32Array;
  private analysing = false;
  private analysisView: Float32Array | null = null;
  // A recalled scene's knobs gliding and its choices waiting for the bar.
  private readonly motion = new KnobMotion();

  constructor(options: { processorOptions: ProcessorOptions }) {
    super();
    const { wasm, patch, generation, events, telemetry, displays, analysis } =
      options.processorOptions;
    this.analysis = new Float32Array(analysis);
    this.events = new EventRingReader(events);
    this.displays = new Float32Array(displays);
    ({ peaks: this.peaks, counters: this.counters } = telemetryViews(telemetry));
    try {
      const engine = PiezoEngine.fromModule(wasm, sampleRate);
      engine.loadPatch(patch);
      this.engine = engine;
      this.adopt(patch, generation);
      this.port.onmessage = (event: MessageEvent<ToProcessor>) => this.receive(event.data);
      this.post({ type: "ready" });
    } catch (error) {
      this.post({ type: "error", message: String(error) });
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const engine = this.engine;
    const out = outputs[0];
    if (!engine || this.failed) return true;

    const now = engine.now();
    const e = this.event;
    while (this.events.peek(e)) {
      // Indexed reads: destructuring a typed array would allocate an iterator.
      const kind = e[0];
      const generation = e[1];
      if (kind === EventKind.SetParam && generation > this.generation) break; // patch not here yet
      this.events.advance();
      try {
        if (kind === EventKind.NoteOn) engine.noteOn(now, e[2], e[4]);
        else if (kind === EventKind.NoteOff) engine.noteOff(now, e[2]);
        // Older generations addressed another patch; the newer one already carries the value.
        else if (generation === this.generation)
          engine.setParamAt(now, this.slots[e[2]], e[3], e[4]);
      } catch {
        // A rejected event (queue full, bad address) is counted, never fatal for the audio.
        Atomics.add(this.counters, Telemetry.EngineErrors, 1);
      }
    }

    const frames = out[0].length;
    this.motion.beforeBlock(engine, now, frames);
    const rendered = engine.render(frames);
    if (typeof rendered === "number") {
      this.fail(`render failed with code ${rendered}`);
      return true;
    }
    if (rendered !== this.source || !this.views || this.views[0].length !== frames) {
      this.views = [rendered[0].subarray(0, frames), rendered[1].subarray(0, frames)];
      this.source = rendered;
    }

    for (let channel = 0; channel < out.length; channel++) {
      const view = this.views[Math.min(channel, 1)];
      out[channel].set(view);
      let peak = this.peaks[channel] * PEAK_DECAY;
      for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(view[i]));
      if (channel < 2) this.peaks[channel] = peak;
    }
    this.publishDisplays(engine);
    this.motion.afterBlock(engine, now + frames);
    if (this.analysing) {
      // A new view only after the engine's memory grew, never per block.
      if (this.analysisView?.buffer !== engine.memoryBuffer()) {
        this.analysisView = engine.analysisView().subarray(0, ANALYSIS.size);
      }
      this.analysis.set(this.analysisView);
    }
    return true;
  }

  // Copies what each display module shows to the page; views are made only after a patch
  // change or a memory growth, never per block.
  private publishDisplays(engine: PiezoEngine): void {
    if (this.displaySlots.length === 0) return;
    if (engine.memoryBuffer() !== this.displayMemory) {
      this.displayViews = this.displaySlots.map((d) => engine.displayView(d.slot, d.size));
      this.displayMemory = engine.memoryBuffer();
    }
    for (let i = 0; i < this.displaySlots.length; i++) {
      const view = this.displayViews[i];
      if (view) this.displays.set(view, this.displaySlots[i].offset);
    }
  }

  private receive(message: ToProcessor): void {
    if (!this.engine || this.failed) return;
    if (message.type === "analysis") {
      this.engine.setAnalysis(message.on);
      this.analysing = message.on;
      return;
    }
    if (message.type === "glide") {
      if (message.generation === this.generation) {
        this.motion.start(message, this.slots, this.engine.now(), sampleRate);
      }
      return;
    }
    if (message.type === "tempo") {
      if (message.generation === this.generation) {
        const slot = message.index < 0 ? -1 : this.slots[message.index];
        this.motion.follow(slot, message.pulsesPerBar);
      }
      return;
    }
    if (message.type === "listen") {
      try {
        this.engine.setListening({ muted: new Set(message.muted), probe: message.probe });
      } catch (error) {
        this.fail(`listening rejected: ${String(error)}`);
      }
      return;
    }
    try {
      this.engine.syncPatch(message.patch);
      this.adopt(message.patch, message.generation);
    } catch (error) {
      this.fail(`patch rejected: ${String(error)}`);
    }
  }

  private adopt(patch: PatchSound, generation: number): void {
    const engine = this.engine!;
    this.slots = patch.modules.map((m) => engine.slotOf(m.id));
    this.generation = generation;
    this.displaySlots = displaySlots(patch, engine.catalog).map((d) => ({
      slot: engine.slotOf(d.moduleId),
      size: d.size,
      offset: d.offset,
    }));
    this.displayMemory = null;
  }

  private fail(message: string): void {
    Atomics.add(this.counters, Telemetry.RenderErrors, 1);
    this.failed = true;
    this.post({ type: "error", message });
  }

  private post(message: FromProcessor): void {
    this.port.postMessage(message);
  }
}

registerProcessor("piezo-engine", EngineProcessor);
