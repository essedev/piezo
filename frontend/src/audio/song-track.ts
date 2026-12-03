// One track of a song playing in the song worklet (song-worklet.ts): its engine fed its events
// block by block, then summed into the output by its gains and level steps. Apart from the
// processor so a test can drive it as the audio thread does. Nothing is allocated per block.
import { EngineError, PiezoEngine } from "@engine/piezo_engine";
import type { PatchSound } from "@engine/patch";

const QUEUE_FULL = -3;

/** The kinds of a track's events, as packed in SongWorkletTrack.events. */
export const SongEvent = { NoteOff: 0, NoteOn: 1, Param: 2 } as const;

/** A track as the worklet plays it, every time already in samples from the song's start. */
export interface SongWorkletTrack {
  sound: PatchSound;
  // Events in the order the engine takes them, 5 numbers each: sample, kind (SongEvent), then a
  // note and a velocity, or a module (its index in sound.modules), a parameter index, a value.
  events: Float64Array;
  left: number;
  right: number;
  // Level steps, 2 numbers each: the sample it starts at and the factor from then on; empty
  // without a level curve.
  level: Float64Array;
}

/** A track's engine and where it is in its events and level steps. */
export class TrackPlayer {
  readonly engine: PiezoEngine;
  private readonly slots: number[];
  private readonly track: SongWorkletTrack;
  private next = 0;
  private step = 0;
  private factor: number;

  constructor(wasm: WebAssembly.Module, track: SongWorkletTrack, sampleRate: number) {
    this.engine = PiezoEngine.fromModule(wasm, sampleRate);
    this.engine.loadPatch(track.sound);
    this.slots = track.sound.modules.map((m) => this.engine.slotOf(m.id));
    this.track = track;
    this.factor = track.level.length > 0 ? 0 : 1;
  }

  /** Queues the events before `end`; a full queue keeps the rest for the next block. Throws
   * any other error of the engine. */
  queue(end: number): void {
    const e = this.track.events;
    while (this.next < e.length && e[this.next] < end) {
      const i = this.next;
      try {
        if (e[i + 1] === SongEvent.NoteOn) this.engine.noteOn(e[i], e[i + 2], e[i + 3]);
        else if (e[i + 1] === SongEvent.NoteOff) this.engine.noteOff(e[i], e[i + 2]);
        else this.engine.setParamAt(e[i], this.slots[e[i + 2]], e[i + 3], e[i + 4]);
      } catch (error) {
        if (error instanceof EngineError && error.code === QUEUE_FULL) return;
        throw error;
      }
      this.next += 5;
    }
  }

  /** Adds `frames` rendered samples, from sample `now` of the song, into `out`. */
  mix(rendered: [Float32Array, Float32Array], out: Float32Array[], now: number, frames: number) {
    const [left, right] = rendered;
    const level = this.track.level;
    const gainLeft = this.track.left;
    const gainRight = this.track.right;
    for (let i = 0; i < frames; i++) {
      while (this.step < level.length && level[this.step] <= now + i) {
        this.factor = level[this.step + 1];
        this.step += 2;
      }
      out[0][i] += left[i] * gainLeft * this.factor;
      if (out.length > 1) out[1][i] += right[i] * gainRight * this.factor;
    }
  }
}
