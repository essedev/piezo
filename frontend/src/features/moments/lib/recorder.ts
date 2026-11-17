// The notes of a moment while the user plays: each key press becomes a note with its start and
// how long it was held, timed from the first note. Pure, the clock is passed in, so the rules
// (limits, held notes, a key pressed again) are tested without a browser.

/** A note of a moment, as the backend stores it (docs/features/moments.md #Il momento). */
export interface MomentNote {
  time_s: number;
  note: number;
  velocity: number;
  duration_s: number;
}

/** What a recording produced: its notes and the duration the page proposes to save. */
export interface Recording {
  notes: MomentNote[];
  // From the first note to the stop, in seconds.
  elapsed_s: number;
  // The last note's end plus a release, as the backend would choose, within the limit.
  proposed_s: number;
  // Notes left out because the moment was full (too many or too long).
  dropped: number;
}

export const MAX_DURATION_S = 60;
export const MAX_NOTES = 1000;
export const RELEASE_TAIL_S = 2;
// The engine needs a held note to last a little: a tap shorter than this is held this long.
export const MIN_NOTE_S = 0.005;

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

interface Held {
  start: number;
  velocity: number;
}

/**
 * Collects the notes played between start and stop, with times in milliseconds from any clock
 * (performance.now in the page). Times count from the first note: the silence before it is not
 * part of the moment. A note still held at the stop ends there; a key pressed again while held
 * ends the first note and starts another, as the keyboard module retriggers.
 */
export class MomentRecorder {
  private readonly notes: MomentNote[] = [];
  private readonly held = new Map<number, Held>();
  private origin: number | null = null;
  private dropped = 0;

  /** Whether the moment has reached its longest duration, counted from the first note. */
  full(nowMs: number): boolean {
    return this.origin !== null && (nowMs - this.origin) / 1000 >= MAX_DURATION_S;
  }

  /** Seconds since the first note, 0 before it. */
  elapsed(nowMs: number): number {
    return this.origin === null ? 0 : Math.max(0, (nowMs - this.origin) / 1000);
  }

  noteOn(note: number, velocity: number, nowMs: number): void {
    if (this.full(nowMs)) {
      this.dropped++;
      return;
    }
    this.origin ??= nowMs;
    if (this.held.has(note)) this.noteOff(note, nowMs);
    this.held.set(note, { start: nowMs, velocity });
  }

  noteOff(note: number, nowMs: number): void {
    const held = this.held.get(note);
    if (!held || this.origin === null) return;
    this.held.delete(note);
    if (this.notes.length >= MAX_NOTES) {
      this.dropped++;
      return;
    }
    const start = (held.start - this.origin) / 1000;
    const end = Math.min((nowMs - this.origin) / 1000, MAX_DURATION_S);
    this.notes.push({
      time_s: round(start),
      note,
      velocity: Math.min(1, Math.max(0.01, held.velocity)),
      duration_s: round(Math.max(MIN_NOTE_S, end - start)),
    });
  }

  /** Ends the recording: notes still held end now. */
  stop(nowMs: number): Recording {
    for (const note of [...this.held.keys()]) this.noteOff(note, nowMs);
    const notes = [...this.notes].sort((a, b) => a.time_s - b.time_s);
    const lastEnd = Math.max(0, ...notes.map((n) => n.time_s + n.duration_s));
    return {
      notes,
      elapsed_s: round(Math.min(this.elapsed(nowMs), MAX_DURATION_S)),
      proposed_s: notes.length ? round(Math.min(MAX_DURATION_S, lastEnd + RELEASE_TAIL_S)) : 0,
      dropped: this.dropped,
    };
  }
}

/** Seconds as the recording timer shows them: 0:07, 1:00. */
export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
