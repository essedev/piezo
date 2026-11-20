// D, Crinali: the spectrum as stacked ridges that recede, each hiding the ones behind it.
import { Lines } from "../lines";
import { hsv } from "../music";
import type { SceneFactory } from "./scene";

const ROWS = 46;
const STEP_S = 0.06;
const BG = [0.004, 0.004, 0.006] as const;

export const ridges: SceneFactory = (g) => {
  const lines = new Lines(g);
  const rows: { row: Float32Array; seed: number; flash: number }[] = [];
  let clock = 0;
  return {
    look: { threshold: 0.3, bloom: 0.7, exposure: 1.2 },
    draw(m, dt) {
      clock += dt;
      if (clock > STEP_S) {
        clock = 0;
        // Each row keeps its own small irregularity, so the hills look drawn, not computed.
        rows.unshift({ row: Float32Array.from(m.fine), seed: Math.random() * 100, flash: m.onset });
        if (rows.length > ROWS) rows.pop();
      }
      const target = g.clearScene(BG);
      const ink = hsv(m.hue, 0.18 + 0.3 * m.hueAmt, 1);
      const squeeze = (g.H / g.W) * 1.9;
      for (let r = rows.length - 1; r >= 0; r--) {
        const { row, seed, flash } = rows[r];
        const z = 1 + r * 0.055;
        const base = -0.66 + (1 - 1 / z) * 1.55;
        const half = 0.46 / z;
        const height = 0.42 / z;
        const pts: [number, number][] = [];
        for (let i = 0; i < row.length; i++) {
          const x = -1 + (2 * i) / (row.length - 1);
          const env = 0.1 + 0.9 * Math.exp(-x * x * 3.4);
          const wobble = 0.05 * Math.sin(i * 0.9 + seed) * Math.sin(i * 0.31 + seed * 1.7);
          pts.push([
            x * half * squeeze,
            base + (row[i] * env + Math.max(0, wobble) * env) * height,
          ]);
        }
        lines.fill(pts, base - 0.02, BG);
        lines.strip(pts, 1.1 * g.dpr, ink, Math.pow(1 - r / ROWS, 0.7) * (0.55 + 1.6 * flash));
      }
      lines.flush(m.time);
      return target;
    },
  };
};
