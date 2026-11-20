// What the scenes read about the music, from the engine's analysis of the output: the same
// values every frame, smoothed for the eye (fast up, slow down), with attacks as a flash that
// fades and the harmony as a slowly turning hue.
import { ANALYSIS } from "../../../audio/analysis";

export class Music {
  time = 0;
  level = 0;
  peak = 0;
  onset = 0;
  centroid = 0.4;
  hue = 0.08;
  hueAmt = 0;
  readonly bands = new Float32Array(ANALYSIS.bands);
  readonly fine = new Float32Array(ANALYSIS.fine);
  readonly left = new Float32Array(ANALYSIS.wave);
  readonly right = new Float32Array(ANALYSIS.wave);
  private onsets = -1;
  private hueX = 1;
  private hueY = 0;

  // calm: with "reduce motion" the scenes move slower and attacks barely flash.
  private readonly calm: boolean;

  constructor(calm: boolean) {
    this.calm = calm;
  }

  update(a: Float32Array, dt: number): void {
    this.time += dt * (this.calm ? 0.4 : 1);
    for (let i = 0; i < ANALYSIS.bands; i++) {
      const raw = a[ANALYSIS.bandsAt + i];
      this.bands[i] += (raw - this.bands[i]) * (raw > this.bands[i] ? 0.55 : Math.min(1, dt * 3));
    }
    for (let i = 0; i < ANALYSIS.fine; i++) {
      const raw = a[ANALYSIS.fineAt + i];
      this.fine[i] += (raw - this.fine[i]) * (raw > this.fine[i] ? 0.7 : Math.min(1, dt * 6));
    }
    this.left.set(a.subarray(ANALYSIS.leftAt, ANALYSIS.leftAt + ANALYSIS.wave));
    this.right.set(a.subarray(ANALYSIS.rightAt, ANALYSIS.rightAt + ANALYSIS.wave));
    this.level += (a[ANALYSIS.rms] * 3 - this.level) * Math.min(1, dt * 8);
    this.peak = Math.max(a[ANALYSIS.peak], this.peak * Math.exp(-dt * 2));
    // The engine counts attacks; a new count is a new attack.
    const onsets = a[ANALYSIS.onsets];
    if (onsets !== this.onsets) {
      if (this.onsets >= 0) this.onset = this.calm ? 0.3 : 1;
      this.onsets = onsets;
    }
    this.onset *= Math.exp(-dt * 6);
    this.centroid += (a[ANALYSIS.centroid] - this.centroid) * Math.min(1, dt * 2);
    const x = a[ANALYSIS.harmonyX],
      y = a[ANALYSIS.harmonyY];
    if (x !== 0 || y !== 0) {
      this.hueX += (x - this.hueX) * Math.min(1, dt * 0.8);
      this.hueY += (y - this.hueY) * Math.min(1, dt * 0.8);
    }
    this.hue = (Math.atan2(this.hueY, this.hueX) / (Math.PI * 2) + 1) % 1;
    this.hueAmt = Math.min(1, Math.hypot(this.hueX, this.hueY) * 2.5);
  }
}

/** A color from hue, saturation and value, all 0 to 1. */
export function hsv(h: number, s: number, v: number): [number, number, number] {
  const k = (n: number) => {
    const x = (n + h * 6) % 6;
    return Math.min(Math.max(Math.abs(x - 3) - 1, 0), 1);
  };
  return [v * (1 - s + s * k(0)), v * (1 - s + s * k(4)), v * (1 - s + s * k(2))];
}
