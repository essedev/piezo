// The outline of a render: for each slice of time, the lowest and highest sample of the two
// channels, which the player draws as bars.

/** The extremes of one slice of the audio, from -1 to 1. */
export interface Slice {
  min: number;
  max: number;
}

/** The audio cut into `count` slices, each with its extremes across the channels. */
export function waveform(channels: readonly Float32Array[], count: number): Slice[] {
  const length = Math.min(...channels.map((c) => c.length));
  if (!Number.isFinite(length) || length === 0 || count <= 0) return [];
  const slices: Slice[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * length) / count));
    let min = 0;
    let max = 0;
    for (const channel of channels) {
      for (let s = start; s < end && s < length; s++) {
        const value = channel[s];
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
    slices.push({ min: Math.max(-1, min), max: Math.min(1, max) });
  }
  return slices;
}
