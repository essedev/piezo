// Lock-free queues on SharedArrayBuffer between the UI thread and the audio thread.
// One writer and one reader each: nobody blocks, the audio side never allocates.

export const EventKind = { NoteOn: 1, NoteOff: 2, SetParam: 3 } as const;

const SLOT = 4; // kind, a, b, value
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
  push(kind: number, a: number, b: number, value: number): boolean {
    const write = Atomics.load(this.indices, 0);
    const read = Atomics.load(this.indices, 1);
    if (((write - read) | 0) >= CAPACITY) return false;
    const at = (write % CAPACITY) * SLOT;
    this.slots[at] = kind;
    this.slots[at + 1] = a;
    this.slots[at + 2] = b;
    this.slots[at + 3] = value;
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

  // Copies the next event into out (length 4); false when the queue is empty.
  pop(out: Float64Array): boolean {
    const read = Atomics.load(this.indices, 1);
    if (read === Atomics.load(this.indices, 0)) return false;
    const at = (((read % CAPACITY) + CAPACITY) % CAPACITY) * SLOT;
    out[0] = this.slots[at];
    out[1] = this.slots[at + 1];
    out[2] = this.slots[at + 2];
    out[3] = this.slots[at + 3];
    Atomics.store(this.indices, 1, (read + 1) | 0);
    return true;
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
