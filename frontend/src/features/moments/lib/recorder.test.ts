import { describe, expect, it } from "vitest";
import { MAX_DURATION_S, MAX_NOTES, MomentRecorder, formatClock } from "./recorder";

describe("MomentRecorder", () => {
  it("times notes from the first one and proposes a release after the last", () => {
    const recorder = new MomentRecorder();
    // Three seconds of silence before the first note are not part of the moment.
    recorder.noteOn(60, 0.8, 3000);
    recorder.noteOff(60, 3500);
    recorder.noteOn(64, 0.5, 3750.4);
    recorder.noteOff(64, 4250);
    const recording = recorder.stop(5000);
    expect(recording.notes).toEqual([
      { time_s: 0, note: 60, velocity: 0.8, duration_s: 0.5 },
      { time_s: 0.75, note: 64, velocity: 0.5, duration_s: 0.5 },
    ]);
    expect(recording.elapsed_s).toBe(2);
    expect(recording.proposed_s).toBe(3.25);
    expect(recording.dropped).toBe(0);
  });

  it("ends held notes at the stop and retriggers a key pressed again", () => {
    const recorder = new MomentRecorder();
    recorder.noteOn(57, 1, 0);
    recorder.noteOn(57, 0.6, 400);
    recorder.noteOn(69, 0.7, 500);
    const { notes } = recorder.stop(1000);
    expect(notes).toEqual([
      { time_s: 0, note: 57, velocity: 1, duration_s: 0.4 },
      { time_s: 0.4, note: 57, velocity: 0.6, duration_s: 0.6 },
      { time_s: 0.5, note: 69, velocity: 0.7, duration_s: 0.5 },
    ]);
  });

  it("keeps a tap long enough for the engine and ignores stray releases", () => {
    const recorder = new MomentRecorder();
    recorder.noteOff(60, 0);
    recorder.noteOn(60, 0.8, 100);
    recorder.noteOff(60, 100);
    expect(recorder.stop(200).notes).toEqual([
      { time_s: 0, note: 60, velocity: 0.8, duration_s: 0.005 },
    ]);
  });

  it("stops taking notes at the limits and says how many it left out", () => {
    const long = new MomentRecorder();
    long.noteOn(60, 0.8, 0);
    expect(long.full(MAX_DURATION_S * 1000)).toBe(true);
    long.noteOn(62, 0.8, MAX_DURATION_S * 1000 + 1);
    const cut = long.stop(MAX_DURATION_S * 1000 + 5000);
    expect(cut.notes).toEqual([{ time_s: 0, note: 60, velocity: 0.8, duration_s: MAX_DURATION_S }]);
    expect(cut.proposed_s).toBe(MAX_DURATION_S);
    expect(cut.elapsed_s).toBe(MAX_DURATION_S);
    expect(cut.dropped).toBe(1);

    const busy = new MomentRecorder();
    for (let i = 0; i <= MAX_NOTES; i++) {
      busy.noteOn(60, 0.5, i * 10);
      busy.noteOff(60, i * 10 + 5);
    }
    const many = busy.stop(20_000);
    expect(many.notes).toHaveLength(MAX_NOTES);
    expect(many.dropped).toBe(1);
  });

  it("proposes nothing when nothing was played", () => {
    expect(new MomentRecorder().stop(1000)).toEqual({
      notes: [],
      elapsed_s: 0,
      proposed_s: 0,
      dropped: 0,
    });
  });
});

describe("formatClock", () => {
  it("shows minutes and seconds", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(7.9)).toBe("0:07");
    expect(formatClock(60)).toBe("1:00");
  });
});
