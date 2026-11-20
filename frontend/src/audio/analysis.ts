// The analysis of the engine's output, carried from the audio thread to the page while the
// screensaver shows it. The layout mirrors Analysis::Field in engine/src/analysis.h; a test
// checks it against the engine.
export const ANALYSIS = {
  rms: 0,
  peak: 1,
  onsets: 2, // grows by one at each attack
  centroid: 3, // brightness, 0 to 1
  harmonyX: 4, // harmony as a direction on the circle of fifths, up to 1 long
  harmonyY: 5,
  bandsAt: 8,
  bands: 32,
  fineAt: 40,
  fine: 96,
  leftAt: 136,
  rightAt: 136 + 2048,
  wave: 2048,
  size: 136 + 2 * 2048,
} as const;

/** The buffer the worklet fills and the page reads, while the analysis is on. */
export function createAnalysis(): SharedArrayBuffer {
  return new SharedArrayBuffer(ANALYSIS.size * 4);
}
