// UI-thread side of the engine: owns the AudioContext and the worklet node, and sends
// events through the shared ring. It never touches the engine itself.
import { paramAddress, type Catalog, type PatchSpec } from "@engine/piezo_engine";
import workletUrl from "./engine-worklet.ts?worker&url";
import type { ProcessorMessage, ProcessorOptions } from "./engine-worklet";
import {
  EventKind,
  EventRingWriter,
  Telemetry,
  createEventRing,
  createTelemetry,
  telemetryViews,
} from "./event-ring";

const SAMPLE_RATE = 48000;
const READY_TIMEOUT_MS = 5000;

export class AudioEngine {
  readonly catalog: Catalog;
  readonly patch: PatchSpec;
  private readonly context: AudioContext;
  private readonly node: AudioWorkletNode;
  private readonly writer: EventRingWriter;
  private readonly peaks: Float32Array;
  private readonly counters: Int32Array;
  private droppedEvents = 0;

  private constructor(
    context: AudioContext,
    node: AudioWorkletNode,
    catalog: Catalog,
    patch: PatchSpec,
    events: SharedArrayBuffer,
    telemetry: SharedArrayBuffer,
  ) {
    this.context = context;
    this.node = node;
    this.catalog = catalog;
    this.patch = patch;
    this.writer = new EventRingWriter(events);
    ({ peaks: this.peaks, counters: this.counters } = telemetryViews(telemetry));
  }

  // Must run from a user gesture: Chrome keeps an AudioContext suspended otherwise.
  static async start(patch: PatchSpec): Promise<AudioEngine> {
    if (!globalThis.crossOriginIsolated) {
      throw new Error(
        "La pagina non è isolata (header COOP/COEP mancanti): SharedArrayBuffer non è disponibile.",
      );
    }
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
    try {
      await context.resume();
      const [wasm] = await Promise.all([
        WebAssembly.compileStreaming(fetch("/engine.wasm")),
        context.audioWorklet.addModule(workletUrl),
      ]);
      const events = createEventRing();
      const telemetry = createTelemetry();
      const processorOptions: ProcessorOptions = { wasm, patch, events, telemetry };
      const node = new AudioWorkletNode(context, "piezo-engine", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions,
      });
      const catalog = await waitForReady(node);
      node.connect(context.destination);
      return new AudioEngine(context, node, catalog, patch, events, telemetry);
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  noteOn(note: number, velocity: number): void {
    this.send(EventKind.NoteOn, note, 0, velocity);
  }

  noteOff(note: number): void {
    this.send(EventKind.NoteOff, note, 0, 0);
  }

  setParam(moduleId: string, paramId: string, value: number): void {
    const { module, param } = paramAddress(this.catalog, this.patch, moduleId, paramId);
    this.send(EventKind.SetParam, module, param, value);
  }

  // Output latency as Chrome reports it: buffer of the context plus the device's.
  latencyMs(): number {
    return (this.context.baseLatency + (this.context.outputLatency || 0)) * 1000;
  }

  sampleRate(): number {
    return this.context.sampleRate;
  }

  levels(): [number, number] {
    return [this.peaks[Telemetry.PeakLeft], this.peaks[Telemetry.PeakRight]];
  }

  problems(): { dropped: number; rejected: number; renderErrors: number } {
    return {
      dropped: this.droppedEvents,
      rejected: Atomics.load(this.counters, Telemetry.EngineErrors),
      renderErrors: Atomics.load(this.counters, Telemetry.RenderErrors),
    };
  }

  onError(listener: (message: string) => void): void {
    this.node.port.addEventListener("message", (event: MessageEvent<ProcessorMessage>) => {
      if (event.data.type === "error") listener(event.data.message);
    });
  }

  async close(): Promise<void> {
    this.node.disconnect();
    await this.context.close();
  }

  private send(kind: number, a: number, b: number, value: number): void {
    if (!this.writer.push(kind, a, b, value)) this.droppedEvents++;
  }
}

function waitForReady(node: AudioWorkletNode): Promise<Catalog> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Il motore audio non ha risposto entro 5 secondi.")),
      READY_TIMEOUT_MS,
    );
    node.port.onmessage = (event: MessageEvent<ProcessorMessage>) => {
      clearTimeout(timer);
      node.port.onmessage = null;
      node.port.start();
      if (event.data.type === "ready") resolve(event.data.catalog);
      else reject(new Error(`Il motore audio non è partito: ${event.data.message}`));
    };
    node.onprocessorerror = () => {
      clearTimeout(timer);
      reject(new Error("Il processore audio si è fermato con un errore."));
    };
  });
}
