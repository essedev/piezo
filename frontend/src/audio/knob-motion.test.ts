import { describe, expect, it } from "vitest";
import { KnobMotion, type MotionEngine } from "./knob-motion";

const RATE = 48000;
const BLOCK = 128;

// An engine that records the knobs set, with a clock output the test drives.
function fakeEngine() {
  const memory = new ArrayBuffer(8);
  const clock = new Float32Array(1);
  const set: { time: number; slot: number; param: number; value: number }[] = [];
  const engine: MotionEngine = {
    setParamAt: (time, slot, param, value) => set.push({ time, slot, param, value }),
    outputView: () => clock,
    memoryBuffer: () => memory,
  };
  return { engine, clock, set };
}

const linear = { min: 0, max: 1, step: 0, scale: "linear" as const };

describe("KnobMotion", () => {
  it("glides a knob to its value over the time asked, step by step", () => {
    const { engine, set } = fakeEngine();
    const motion = new KnobMotion();
    motion.start(
      {
        frames: RATE / 10,
        moves: [{ index: 0, param: 2, from: 0, to: 1, spec: linear }],
        switches: [],
      },
      [7],
      0,
      RATE,
    );
    for (let now = 0; now < RATE / 5; now += BLOCK) motion.beforeBlock(engine, now, BLOCK);
    expect(set.at(-1)).toMatchObject({ slot: 7, param: 2, value: 1 });
    // Ten steps of 10 ms; the last one lands at 0.1 s.
    expect(set).toHaveLength(10);
    expect(set.at(-1)!.time).toBeLessThanOrEqual(RATE / 10);
    expect(set.at(-1)!.time).toBeGreaterThan(RATE / 10 - BLOCK * 2);
  });

  it("a new recall glides on from where the knob is", () => {
    const { engine, set } = fakeEngine();
    const motion = new KnobMotion();
    const move = (to: number) => ({ index: 0, param: 0, from: 0, to, spec: linear });
    motion.start({ frames: RATE, moves: [move(1)], switches: [] }, [3], 0, RATE);
    for (let now = 0; now < RATE / 2; now += BLOCK) motion.beforeBlock(engine, now, BLOCK);
    const halfway = set.at(-1)!.value;
    expect(halfway).toBeGreaterThan(0.4);
    expect(halfway).toBeLessThan(0.6);
    motion.start({ frames: RATE / 100, moves: [move(0)], switches: [] }, [3], RATE / 2, RATE);
    const before = set.length;
    // 10 ms: the one step falls in the fourth block.
    for (let i = 0; i < 4; i++) motion.beforeBlock(engine, RATE / 2 + i * BLOCK, BLOCK);
    expect(set.slice(before)).toHaveLength(1);
    expect(set.at(-1)!.value).toBe(0);
    // The old glide does not come back.
    for (let now = RATE / 2; now < RATE * 2; now += BLOCK) motion.beforeBlock(engine, now, BLOCK);
    expect(set.at(-1)!.value).toBe(0);
  });

  it("a choice switches on the first pulse of the next bar of the clock", () => {
    const { engine, clock, set } = fakeEngine();
    const motion = new KnobMotion();
    motion.follow(5, 4);
    let now = 0;
    const pulse = (high: boolean) => {
      clock[0] = high ? 1 : 0;
      motion.beforeBlock(engine, now, BLOCK);
      motion.afterBlock(engine, now + BLOCK);
      now += BLOCK;
    };
    // The first pulse is a downbeat; then two more pulses go by.
    for (const p of [true, false, true, false, true, false]) pulse(p);
    motion.start(
      { frames: RATE, moves: [], switches: [{ index: 0, param: 1, value: 3 }] },
      [9],
      now,
      RATE,
    );
    pulse(true);
    pulse(false);
    expect(set).toHaveLength(0);
    pulse(true); // the fifth pulse: a new bar
    pulse(false);
    expect(set).toEqual([{ time: now - BLOCK, slot: 9, param: 1, value: 3 }]);
  });

  it("without a clock a choice switches when the glide ends", () => {
    const { engine, set } = fakeEngine();
    const motion = new KnobMotion();
    motion.start(
      { frames: BLOCK * 4, moves: [], switches: [{ index: 0, param: 0, value: 2 }] },
      [1],
      0,
      RATE,
    );
    for (let now = 0; now < BLOCK * 4; now += BLOCK) motion.beforeBlock(engine, now, BLOCK);
    expect(set).toHaveLength(0);
    motion.beforeBlock(engine, BLOCK * 4, BLOCK);
    expect(set).toEqual([{ time: BLOCK * 4, slot: 1, param: 0, value: 2 }]);
  });
});
