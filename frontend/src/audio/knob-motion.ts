// Knobs moving by themselves in the worklet (docs/features/scenes.md #Come suona un richiamo):
// a recalled scene's knobs gliding step by step, and its choices waiting for the next bar of
// the tempo's clock. Plain code over a small engine interface, so it is tested without audio.
import { glideSteps } from "@engine/glide";
import type { ParamSpec } from "@engine/piezo_engine";

/** A knob gliding: where it starts unless it is gliding already, where it goes, its kind. */
export interface GlideMove {
  index: number;
  param: number;
  from: number;
  to: number;
  spec: Pick<ParamSpec, "min" | "max" | "step" | "scale">;
}

/** A scene recalled over `frames`: knobs that glide, choices that switch on the next bar. */
export interface GlideRequest {
  frames: number;
  moves: GlideMove[];
  switches: { index: number; param: number; value: number }[];
}

/** What the motion needs of the engine. */
export interface MotionEngine {
  setParamAt(time: number, slot: number, param: number, value: number): void;
  outputView(slot: number, output: number): Float32Array;
  memoryBuffer(): ArrayBuffer;
}

export class KnobMotion {
  // Gliding knobs: engine slot, parameter, the frames of each step and its value, the next one.
  private glides: { slot: number; param: number; at: number[]; values: number[]; next: number }[] =
    [];
  // The last value each gliding knob was given, by "slot.param": a new glide starts from there.
  private glided = new Map<string, number>();
  // Choices waiting for a frame, or for the next bar (Infinity) until the clock says it came.
  private switches: { slot: number; param: number; value: number; frame: number }[] = [];
  private clockSlot = -1;
  private clockView: Float32Array | null = null;
  private clockMemory: ArrayBuffer | null = null;
  private clockHigh = false;
  private pulses = 0;
  private pulsesPerBar = 0;

  /** A recall arrived: its steps computed now, on the message, never while rendering. */
  start(request: GlideRequest, slots: number[], now: number, sampleRate: number): void {
    this.glides = this.glides.filter((g) => g.next < g.at.length);
    this.switches = this.switches.filter((s) => s.frame !== -1);
    for (const move of request.moves) {
      const slot = slots[move.index];
      this.glides = this.glides.filter((g) => !(g.slot === slot && g.param === move.param));
      const from = this.glided.get(`${slot}.${move.param}`) ?? move.from;
      const steps = glideSteps(move.spec, from, move.to, request.frames / sampleRate);
      this.glides.push({
        slot,
        param: move.param,
        at: steps.map((s) => now + Math.round(s.t * sampleRate)),
        values: steps.map((s) => s.value),
        next: 0,
      });
    }
    for (const s of request.switches) {
      this.switches.push({
        slot: slots[s.index],
        param: s.param,
        value: s.value,
        frame: this.clockSlot < 0 ? now + request.frames : Infinity,
      });
    }
  }

  /** The tempo's clock; counting starts when it is first seen, and the same clock keeps it. */
  follow(slot: number, pulsesPerBar: number): void {
    if (slot !== this.clockSlot) {
      this.clockSlot = slot;
      this.clockView = null;
      this.pulses = 0;
      this.clockHigh = false;
    }
    this.pulsesPerBar = pulsesPerBar;
  }

  /** Before a block: the glide steps and the switches that fall in it. Allocation-free. */
  beforeBlock(engine: MotionEngine, now: number, frames: number): void {
    for (const g of this.glides) {
      while (g.next < g.at.length && g.at[g.next] < now + frames) {
        engine.setParamAt(now, g.slot, g.param, g.values[g.next]);
        this.glided.set(`${g.slot}.${g.param}`, g.values[g.next]);
        g.next++;
      }
    }
    for (const s of this.switches) {
      if (s.frame < now + frames) {
        engine.setParamAt(now, s.slot, s.param, s.value);
        s.frame = -1;
      }
    }
  }

  /** After a block: a rising edge of the clock is a pulse, and the first pulse of a bar
   * releases the choices waiting for it, at the next block. */
  afterBlock(engine: MotionEngine, now: number): void {
    if (this.clockSlot < 0) return;
    if (!this.clockView || engine.memoryBuffer() !== this.clockMemory) {
      this.clockView = engine.outputView(this.clockSlot, 0);
      this.clockMemory = engine.memoryBuffer();
    }
    const high = this.clockView[0] > 0.5;
    if (high && !this.clockHigh) {
      if (this.pulsesPerBar > 0 && this.pulses % this.pulsesPerBar === 0) {
        for (const s of this.switches) if (s.frame === Infinity) s.frame = now;
      }
      this.pulses++;
    }
    this.clockHigh = high;
  }
}
