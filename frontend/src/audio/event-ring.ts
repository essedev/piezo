// Lock-free queues on SharedArrayBuffer between the UI thread and the audio thread.
// One writer and one reader each: nobody blocks, the audio side never allocates.

export const EventKind = { NoteOn: 1, NoteOff: 2, SetParam: 3 } as const;

// kind, patch generation, a, b, value. Parameter events address modules by their index in a
// given patch, so the reader holds them back until it has that patch.
const SLOT = 5;
const CAPACITY = 512;
const HEADER_BYTES = 8; // write index, read index (Int32)

export function createEventRing(): SharedArrayBuffer {
  return new SharedArrayBuffer(HEADER_BYTES + CAPACITY * SLOT * Float64Array.BYTES_PER_ELEMENT);
}

export class EventRingWriter {
  private readonly indices: Int32Array;
  private readonly slots: Float64Array;

  constructor(buffer: SharedArrayBuffer) {
    this.indices = new Int32Array(buffer, 0, 2);
    this.slots = new Float64Array(buffer, HEADER_BYTES, CAPACITY * SLOT);
  }

  // False when the audio thread is too far behind: the event is dropped.
  push(kind: number, generation: number, a: number, b: number, value: number): boolean {
    const write = Atomics.load(this.indices, 0);
    const read = Atomics.load(this.indices, 1);
    if (((write - read) | 0) >= CAPACITY) return false;
    const at = (write % CAPACITY) * SLOT;
    this.slots[at] = kind;
    this.slots[at + 1] = generation;
    this.slots[at + 2] = a;
    this.slots[at + 3] = b;
    this.slots[at + 4] = value;
    Atomics.store(this.indices, 0, (write + 1) | 0);
    return true;
  }
}

export class EventRingReader {
  private readonly indices: Int32Array;
  private readonly slots: Float64Array;

  constructor(buffer: SharedArrayBuffer) {
    this.indices = new Int32Array(buffer, 0, 2);
    this.slots = new Float64Array(buffer, HEADER_BYTES, CAPACITY * SLOT);
  }

  // Copies the next event into out (length 5) without consuming it; false when empty.
  peek(out: Float64Array): boolean {
    const read = Atomics.load(this.indices, 1);
    if (read === Atomics.load(this.indices, 0)) return false;
    const at = (((read % CAPACITY) + CAPACITY) % CAPACITY) * SLOT;
    for (let i = 0; i < SLOT; i++) out[i] = this.slots[at + i];
    return true;
  }

  // Consumes the event last returned by peek().
  advance(): void {
    Atomics.store(this.indices, 1, (Atomics.load(this.indices, 1) + 1) | 0);
  }
}

// Written by the audio thread, read by the UI: decaying peak per channel and error counters.
export const Telemetry = { PeakLeft: 0, PeakRight: 1, RenderErrors: 0, EngineErrors: 1 } as const;

export function createTelemetry(): SharedArrayBuffer {
  return new SharedArrayBuffer(16);
}

export function telemetryViews(buffer: SharedArrayBuffer): {
  peaks: Float32Array;
  counters: Int32Array;
} {
  return { peaks: new Float32Array(buffer, 0, 2), counters: new Int32Array(buffer, 8, 2) };
}
