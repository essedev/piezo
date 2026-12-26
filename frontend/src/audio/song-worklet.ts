// AudioWorklet processor that plays a song (docs/features/songs.md #The page (P5)): one engine per
// track (song-track.ts), each fed its notes and parameter changes block by block, as
// renderMoment does, so a track sounds sample for sample as the backend renders it. The tracks
// are summed by their gains, balance and level steps, as the backend's mix: no limiter here,
// the render is what holds the peaks. Nothing is allocated in process().
import { followPeak, telemetryViews } from "./event-ring";
import { TrackPlayer, type SongWorkletTrack } from "./song-track";

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface SongProcessorOptions {
  wasm: WebAssembly.Module;
  tracks: SongWorkletTrack[];
  // The song's length in samples: past it the processor is silent and says so once.
  frames: number;
  // Where the levels of the song's output go, as the engine's own.
  telemetry: SharedArrayBuffer;
}

export type FromSongProcessor =
  { type: "ready" } | { type: "ended" } | { type: "error"; message: string };

class SongProcessor extends AudioWorkletProcessor {
  private readonly players: TrackPlayer[] = [];
  private readonly frames: number;
  private readonly peaks: Float32Array;
  private now = 0;
  private done = false;

  constructor(options: { processorOptions: SongProcessorOptions }) {
    super();
    const { wasm, tracks, frames, telemetry } = options.processorOptions;
    this.frames = frames;
    this.peaks = telemetryViews(telemetry).peaks;
    try {
      for (const track of tracks) this.players.push(new TrackPlayer(wasm, track, sampleRate));
      this.post({ type: "ready" });
    } catch (error) {
      this.fail(String(error));
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const frames = out[0].length;
    for (const channel of out) channel.fill(0);
    if (this.done) return true;
    try {
      for (const player of this.players) {
        player.queue(this.now + frames);
        const rendered = player.engine.render(frames);
        if (typeof rendered === "number") throw new Error(`render failed with code ${rendered}`);
        player.mix(rendered, out, this.now, frames);
      }
    } catch (error) {
      this.fail(String(error));
      return true;
    }
    for (let channel = 0; channel < out.length && channel < 2; channel++)
      followPeak(this.peaks, channel, out[channel]);
    this.now += frames;
    if (this.now >= this.frames) {
      this.done = true;
      this.post({ type: "ended" });
    }
    return true;
  }

  private fail(message: string): void {
    this.done = true;
    this.post({ type: "error", message });
  }

  private post(message: FromSongProcessor): void {
    this.port.postMessage(message);
  }
}

registerProcessor("piezo-song", SongProcessor);
