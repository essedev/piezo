import { describe, expect, it } from "vitest";
import { waveform } from "./waveform";

describe("waveform", () => {
  it("keeps the extremes of each slice across the channels", () => {
    const left = new Float32Array([0.1, -0.5, 0.2, 0.9, 0, 0]);
    const right = new Float32Array([0.3, 0, -0.25, 0, 0, -1.5]);
    expect(waveform([left, right], 3)).toEqual([
      { min: -0.5, max: 0.30000001192092896 },
      { min: -0.25, max: 0.8999999761581421 },
      { min: -1, max: 0 },
    ]);
  });

  it("gives nothing for no audio and repeats samples when slices outnumber them", () => {
    expect(waveform([new Float32Array(0)], 10)).toEqual([]);
    expect(waveform([new Float32Array([0.5, -0.5])], 4)).toEqual([
      { min: 0, max: 0.5 },
      { min: 0, max: 0.5 },
      { min: -0.5, max: 0 },
      { min: -0.5, max: 0 },
    ]);
  });
});
