// Page-thread side of the engine: owns the AudioContext and the worklet node. Structural
// patch changes go as messages, parameters and notes through the shared ring.
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, type Patch, type PatchSound, type PortRef } from "@engine/patch";
import { unrollPatch, unrolledOutput, type Unrolled } from "@engine/unroll";
import workletUrl from "./engine-worklet.ts?worker&url";
import songWorkletUrl from "./song-worklet.ts?worker&url";
import type { FromSongProcessor, SongProcessorOptions } from "./song-worklet";
import type { SongWorkletTrack } from "./song-track";
import type { FromProcessor, ProcessorOptions, ToProcessor } from "./engine-worklet";
import { createAnalysis } from "./analysis";
import { createDisplays, displaySlots } from "./displays";
import type { EngineModule } from "./engine-module";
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
// How long the audio started only to listen stays on after the last sound.
const RELEASE_AFTER_MS = 400;
// The stretch of a recording its level is read from, in samples: about 40 ms.
const LEVEL_SAMPLES = 2048;

// The peaks of a recording around a moment of it.
function bufferPeaks(buffer: AudioBuffer, position: number): [number, number] {
  const end = Math.round(position * buffer.sampleRate);
  const peak = (channel: number) => {
    const samples = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
    let highest = 0;
    for (let i = Math.max(0, end - LEVEL_SAMPLES); i < Math.min(end, samples.length); i++)
      highest = Math.max(highest, Math.abs(samples[i]));
    return highest;
  };
  return [peak(0), peak(1)];
}

// Same modules (id and type, in order) and same cables: only parameters differ.
function sameStructure(a: PatchSound, b: PatchSound): boolean {
  if (a.modules.length !== b.modules.length || a.cables.length !== b.cables.length) return false;
  const modulesMatch = a.modules.every(
    (m, i) => m.id === b.modules[i].id && m.type === b.modules[i].type,
  );
  // A new depth on a cable into a parameter travels with the structure, as set_amount.
  return (
    modulesMatch &&
    a.cables.every(
      (c, i) => cableKey(c) === cableKey(b.cables[i]) && c.amount === b.cables[i].amount,
    )
  );
}

/** A recording or a song playing on the page's context: where it is, in seconds, and the way to
 * stop it. */
export interface Playback {
  position(): number;
  stop(): void;
}

export class AudioEngine {
  private readonly context: AudioContext;
  private readonly wasm: WebAssembly.Module;
  private songModule: Promise<void> | null = null;
  private readonly node: AudioWorkletNode;
  // Playback volume after the engine, for fades: it never changes what the engine renders.
  private readonly master: GainNode;
  private readonly catalog: Catalog;
  private readonly writer: EventRingWriter;
  private readonly peaks: Float32Array;
  private readonly counters: Int32Array;
  private readonly displays: Float32Array;
  private readonly analysisBuffer: Float32Array;
  // Where each display module's picture sits, by module id, for the current patch.
  private displayAt = new Map<string, Float32Array>();
  // The patch the user sees, and what the engine plays: its sub-patches unrolled.
  private patch: Patch;
  private unrolled: Unrolled;
  // What the user isolates, on the cables they see: mapped again after every structural change.
  private listened: { muted: string[]; probe: PortRef | null } = { muted: [], probe: null };
  // The clock and bar last sent to the worklet, to send them again only when they change.
  private tempoKey = "";
  private generation = 0;
  private droppedEvents = 0;
  // What plays instead of the live patch (a song, a render): how many, and their level.
  private instead = 0;
  private insteadLevels: (() => [number, number]) | null = null;
  // Set when the audio was started only for that: called once nothing plays any more.
  private release: (() => void) | null = null;
  // How to end each thing playing instead, for when the audio goes away under it.
  private readonly endings = new Set<() => void>();
  private closed = false;
  private held = 0;

  private constructor(
    context: AudioContext,
    wasm: WebAssembly.Module,
    node: AudioWorkletNode,
    master: GainNode,
    catalog: Catalog,
    patch: Patch,
    events: SharedArrayBuffer,
    telemetry: SharedArrayBuffer,
    displays: SharedArrayBuffer,
    analysis: SharedArrayBuffer,
  ) {
    this.context = context;
    this.wasm = wasm;
    this.node = node;
    this.master = master;
    this.catalog = catalog;
    this.patch = patch;
    this.unrolled = unrollPatch(patch, catalog);
    this.writer = new EventRingWriter(events);
    ({ peaks: this.peaks, counters: this.counters } = telemetryViews(telemetry));
    this.displays = new Float32Array(displays);
    this.analysisBuffer = new Float32Array(analysis);
    this.placeDisplays();
  }

  /** Turns on or off the analysis of the output, which costs the audio thread an FFT a hop. */
  setAnalysis(on: boolean): void {
    const message: ToProcessor = { type: "analysis", on };
    this.node.port.postMessage(message);
  }

  /**
   * What the user isolates: cables muted by key, and an output played alone in place of the
   * speakers. Listening only: the patch, and every render of it, stay whole.
   */
  listen(muted: Iterable<string>, probe: PortRef | null): void {
    this.listened = { muted: [...muted], probe };
    this.sendListening();
  }

  // The engine knows the unrolled cables: a cable the user mutes is every cable it became.
  private sendListening(): void {
    const { muted, probe } = this.listened;
    const message: ToProcessor = {
      type: "listen",
      muted: muted.flatMap((key) => this.unrolled.cablesOf.get(key) ?? []),
      probe: probe && unrolledOutput(this.patch, probe),
    };
    this.node.port.postMessage(message);
  }

  /** The analysis of the output (layout in analysis.ts), live while it is on. */
  analysis(): Float32Array {
    return this.analysisBuffer;
  }

  /** What a display module shows, a live view the audio thread keeps writing; null if none. */
  display(moduleId: string): Float32Array | null {
    return this.displayAt.get(moduleId) ?? null;
  }

  private placeDisplays(): void {
    this.displayAt = new Map(
      displaySlots(this.unrolled.sound, this.catalog).map((d) => [
        d.moduleId,
        this.displays.subarray(d.offset, d.offset + d.size),
      ]),
    );
  }

  // Must run from a user gesture: Chrome keeps an AudioContext suspended otherwise.
  // With `release` the audio starts only to play a song or a render: the live patch stays silent,
  // and `release` is called when nothing plays any more.
  static async start(
    engine: EngineModule,
    patch: Patch,
    release: (() => void) | null = null,
  ): Promise<AudioEngine> {
    if (!globalThis.crossOriginIsolated) {
      throw new Error(
        say(
          "The page is not isolated (COOP/COEP headers missing): SharedArrayBuffer is not available.",
          "La pagina non è isolata (header COOP/COEP mancanti): SharedArrayBuffer non è disponibile.",
        ),
      );
    }
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
    try {
      await context.resume();
      await context.audioWorklet.addModule(workletUrl);
      const events = createEventRing();
      const telemetry = createTelemetry();
      const displays = createDisplays();
      const analysis = createAnalysis();
      const processorOptions: ProcessorOptions = {
        wasm: engine.wasm,
        patch: unrollPatch(patch, engine.catalog).sound,
        generation: 0,
        events,
        telemetry,
        displays,
        analysis,
      };
      const node = new AudioWorkletNode(context, "piezo-engine", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions,
      });
      await waitForReady(node);
      const master = new GainNode(context, { gain: release ? 0 : 1 });
      node.connect(master).connect(context.destination);
      const started = new AudioEngine(
        context,
        engine.wasm,
        node,
        master,
        engine.catalog,
        patch,
        events,
        telemetry,
        displays,
        analysis,
      );
      started.release = release;
      return started;
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  // Brings the engine to the patch, its sub-patches unrolled: a message for structural changes,
  // ring events otherwise.
  sync(patch: Patch, morphS = 0): void {
    const previous = this.unrolled.sound;
    this.patch = patch;
    this.unrolled = unrollPatch(patch, this.catalog);
    const sound = this.unrolled.sound;
    if (!sameStructure(previous, sound)) {
      this.placeDisplays();
      this.generation++;
      const message: ToProcessor = { type: "patch", generation: this.generation, patch: sound };
      this.node.port.postMessage(message);
      if (this.listened.muted.length > 0 || this.listened.probe) this.sendListening();
      this.followTempo(true);
      return;
    }
    // A recall with a glide: knobs glide in the worklet, choices wait for the next bar.
    const glide: Extract<ToProcessor, { type: "glide" }> = {
      type: "glide",
      generation: this.generation,
      frames: Math.round(morphS * this.context.sampleRate),
      moves: [],
      switches: [],
    };
    sound.modules.forEach((module, index) => {
      const before = previous.modules[index].params;
      const spec = this.catalog.modules.find((m) => m.type === module.type);
      spec?.params.forEach((param, paramIndex) => {
        const value = module.params[param.id];
        if (value === before[param.id]) return;
        if (morphS <= 0) this.send(EventKind.SetParam, index, paramIndex, value);
        else if (param.options.length > 0) {
          glide.switches.push({ index, param: paramIndex, value });
        } else {
          glide.moves.push({
            index,
            param: paramIndex,
            from: before[param.id],
            to: value,
            spec: { min: param.min, max: param.max, step: param.step, scale: param.scale },
          });
        }
      });
    });
    if (glide.moves.length + glide.switches.length > 0) this.node.port.postMessage(glide);
    this.followTempo(false);
  }

  // The clock of the patch's tempo for the worklet: sent again when it or its bar changes.
  private followTempo(always: boolean): void {
    const tempo = this.patch.tempo;
    const index = tempo ? this.unrolled.sound.modules.findIndex((m) => m.id === tempo.clock) : -1;
    const clock = index >= 0 ? this.unrolled.sound.modules[index] : null;
    const pulsesPerBar = clock && tempo ? tempo.beats_per_bar * (clock.params.division ?? 1) : 0;
    const key = `${index}:${pulsesPerBar}`;
    if (!always && key === this.tempoKey) return;
    this.tempoKey = key;
    const message: ToProcessor = {
      type: "tempo",
      generation: this.generation,
      index,
      pulsesPerBar,
    };
    this.node.port.postMessage(message);
  }

  // Ramps the playback volume to a level, resolving when the ramp is over.
  fadeTo(level: number, ms: number): Promise<void> {
    const now = this.context.currentTime;
    const gain = this.master.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(level, now + ms / 1000);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Something plays instead of the live patch, which stays silent until backToLive().
  private playInstead(levels: () => [number, number]): void {
    this.instead++;
    this.insteadLevels = levels;
  }

  // The live patch comes back, unless something else took its place meanwhile; or the audio is
  // given back when it was started only to listen. A moment later, not to stop and start between
  // a render and the next one the user clicks.
  private backToLive(): void {
    this.instead--;
    if (this.instead > 0 || this.closed) return;
    this.insteadLevels = null;
    this.settle();
    this.restoreLive(120);
  }

  /** Brings the live patch back to its level, unless it has to stay silent: something plays in
   * its place, or the audio was started only for that. */
  restoreLive(ms: number): void {
    if (this.closed || this.release || this.instead > 0) return;
    void this.fadeTo(1, ms);
  }

  // Gives the audio back shortly, if it was started only to listen and nothing plays or is about to.
  private settle(): void {
    setTimeout(() => {
      if (this.instead === 0 && this.held === 0) this.release?.();
    }, RELEASE_AFTER_MS);
  }

  /** Keeps the audio on while something gets ready to play; the function it returns ends that. */
  hold(): () => void {
    this.held++;
    let holding = true;
    return () => {
      if (!holding) return;
      holding = false;
      this.held--;
      this.settle();
    };
  }

  /** Whether the audio was given back: nothing sounds here any more. */
  get off(): boolean {
    return this.closed;
  }

  /** The audio started only to listen stays on, with the live patch in it. */
  keep(): void {
    if (!this.release) return;
    this.release = null;
    this.restoreLive(120);
  }

  // Plays decoded audio (a moment's render) on this context, straight to the output, with the
  // live engine faded out meanwhile so only the recording is heard; onEnded runs once, when it
  // ends or is stopped, after the engine is back.
  playBuffer(buffer: AudioBuffer, onEnded: () => void): Playback {
    const source = new AudioBufferSourceNode(this.context, { buffer });
    source.connect(this.context.destination);
    void this.fadeTo(0, 60);
    const startAt = this.context.currentTime + 0.07;
    const position = () =>
      Math.min(buffer.duration, Math.max(0, this.context.currentTime - startAt));
    this.playInstead(() => bufferPeaks(buffer, position()));
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      this.endings.delete(finish);
      source.disconnect();
      this.backToLive();
      onEnded();
    };
    source.onended = finish;
    this.endings.add(finish);
    source.start(startAt);
    return {
      position,
      stop: () => source.stop(),
    };
  }

  /**
   * Plays a song prepared for the song worklet (features/songs/lib/song-player.ts), from its
   * start, while the live patch fades out; it fades back in when the song ends or stops.
   * Errors of the song's engines come to `onEnded` as a message.
   */
  async playSong(
    song: { tracks: SongWorkletTrack[]; frames: number },
    onEnded: (error: string | null) => void,
  ): Promise<Playback> {
    const telemetry = createTelemetry();
    const { peaks } = telemetryViews(telemetry);
    const length = song.frames / this.context.sampleRate;
    let node: AudioWorkletNode | null = null;
    let startAt: number | null = null;
    let over = false;
    // Ends the wait for the processor: when it is ready, and when there is nothing to wait for.
    let wake = () => {};
    const finish = (error: string | null) => {
      if (over) return;
      over = true;
      this.endings.delete(end);
      node?.disconnect();
      this.backToLive();
      onEnded(error);
      wake();
    };
    const end = () => finish(null);
    this.playInstead(() => [peaks[Telemetry.PeakLeft], peaks[Telemetry.PeakRight]]);
    this.endings.add(end);
    try {
      await this.loadSongModule();
      if (!over) {
        const processorOptions: SongProcessorOptions = { wasm: this.wasm, telemetry, ...song };
        node = new AudioWorkletNode(this.context, "piezo-song", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions,
        });
        node.port.onmessage = (event: MessageEvent<FromSongProcessor>) => {
          if (event.data.type === "ready") wake();
          else if (event.data.type === "ended") finish(null);
          else finish(event.data.message);
        };
        node.onprocessorerror = () => finish(processorStopped());
        const timer = setTimeout(() => finish(noAnswer()), READY_TIMEOUT_MS);
        await new Promise<void>((resolve) => (wake = resolve));
        clearTimeout(timer);
      }
      if (!over) await this.fadeTo(0, 120);
      if (!over) {
        node?.connect(this.context.destination);
        startAt = this.context.currentTime;
      }
    } catch (error) {
      finish(error instanceof Error ? error.message : String(error));
    }
    return {
      position: () =>
        startAt === null ? 0 : Math.min(length, Math.max(0, this.context.currentTime - startAt)),
      stop: end,
    };
  }

  // Once per context; a failed load is tried again by the next song.
  private loadSongModule(): Promise<void> {
    this.songModule ??= this.context.audioWorklet.addModule(songWorkletUrl).catch((error) => {
      this.songModule = null;
      throw error;
    });
    return this.songModule;
  }

  noteOn(note: number, velocity: number): void {
    this.send(EventKind.NoteOn, note, 0, velocity);
  }

  noteOff(note: number): void {
    this.send(EventKind.NoteOff, note, 0, 0);
  }

  // Output latency as Chrome reports it: buffer of the context plus the device's.
  latencyMs(): number {
    return (this.context.baseLatency + (this.context.outputLatency || 0)) * 1000;
  }

  sampleRate(): number {
    return this.context.sampleRate;
  }

  /** The level of what is heard: the live patch, or what plays instead of it. */
  levels(): [number, number] {
    if (this.insteadLevels) return this.insteadLevels();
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
    this.node.port.addEventListener("message", (event: MessageEvent<FromProcessor>) => {
      if (event.data.type === "error") listener(event.data.message);
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const end of [...this.endings]) end();
    this.node.disconnect();
    this.master.disconnect();
    await this.context.close();
  }

  private send(kind: number, a: number, b: number, value: number): void {
    if (!this.writer.push(kind, this.generation, a, b, value)) this.droppedEvents++;
  }
}

const noAnswer = () =>
  say(
    "The audio engine did not answer within 5 seconds.",
    "Il motore audio non ha risposto entro 5 secondi.",
  );

const processorStopped = () =>
  say(
    "The audio processor stopped with an error.",
    "Il processore audio si è fermato con un errore.",
  );

function waitForReady(node: AudioWorkletNode): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(noAnswer())), READY_TIMEOUT_MS);
    node.port.onmessage = (event: MessageEvent<FromProcessor>) => {
      clearTimeout(timer);
      node.port.onmessage = null;
      node.port.start();
      if (event.data.type === "ready") resolve();
      else
        reject(
          new Error(
            say(
              `The audio engine did not start: ${event.data.message}`,
              `Il motore audio non è partito: ${event.data.message}`,
            ),
          ),
        );
    };
    node.onprocessorerror = () => {
      clearTimeout(timer);
      reject(new Error(processorStopped()));
    };
  });
}
