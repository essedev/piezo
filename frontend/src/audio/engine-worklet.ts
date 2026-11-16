// AudioWorklet processor: hosts engine.wasm on the audio thread. The graph lives in the
// engine; this file only moves events in and samples out, without allocating in process().
import { PiezoEngine, type PatchSpec } from "@engine/piezo_engine";
import { EventKind, EventRingReader, Telemetry, telemetryViews } from "./event-ring";

// AudioWorkletGlobalScope is not in the TypeScript DOM lib.
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface ProcessorOptions {
  wasm: WebAssembly.Module;
  patch: PatchSpec;
  events: SharedArrayBuffer;
  telemetry: SharedArrayBuffer;
}

export type ProcessorMessage =
  { type: "ready"; catalog: PiezoEngine["catalog"] } | { type: "error"; message: string };

const PEAK_DECAY = 0.95; // per 128-frame block: about 60 ms to fall by half

class EngineProcessor extends AudioWorkletProcessor {
  private engine: PiezoEngine | null = null;
  private readonly events: EventRingReader;
  private readonly event = new Float64Array(4);
  private readonly peaks: Float32Array;
  private readonly counters: Int32Array;
  private views: [Float32Array, Float32Array] | null = null;
  private source: [Float32Array, Float32Array] | null = null;
  private failed = false;

  constructor(options: { processorOptions: ProcessorOptions }) {
    super();
    const { wasm, patch, events, telemetry } = options.processorOptions;
    this.events = new EventRingReader(events);
    ({ peaks: this.peaks, counters: this.counters } = telemetryViews(telemetry));
    try {
      const engine = new PiezoEngine(wasm, sampleRate);
      engine.loadPatch(patch);
      this.engine = engine;
      this.post({ type: "ready", catalog: engine.catalog });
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
    while (this.events.pop(e)) {
      // Indexed reads: destructuring a typed array would allocate an iterator.
      const kind = e[0];
      const a = e[1];
      const b = e[2];
      const value = e[3];
      try {
        if (kind === EventKind.NoteOn) engine.noteOn(now, a, value);
        else if (kind === EventKind.NoteOff) engine.noteOff(now, a);
        else if (kind === EventKind.SetParam) engine.setParamAt(now, a, b, value);
      } catch {
        // A rejected event (queue full, bad address) is counted, never fatal for the audio.
        Atomics.add(this.counters, Telemetry.EngineErrors, 1);
      }
    }

    const frames = out[0].length;
    const rendered = engine.render(frames);
    if (typeof rendered === "number") {
      Atomics.add(this.counters, Telemetry.RenderErrors, 1);
      this.failed = true;
      this.post({ type: "error", message: `render failed with code ${rendered}` });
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
    return true;
  }

  private post(message: ProcessorMessage): void {
    this.port.postMessage(message);
  }
}

registerProcessor("piezo-engine", EngineProcessor);
