// E, Lissajous: left against right as on an XY scope, with the phosphor's persistence.
import { Lines } from "../lines";
import { hsv } from "../music";
import type { SceneFactory } from "./scene";

export const lissajous: SceneFactory = (g) => {
  const lines = new Lines(g);
  return {
    look: { threshold: 0.12, bloom: 1.3, exposure: 1.3 },
    draw(m) {
      return g.withTrails(0.8, () => {
        const aspect = g.W / g.H;
        const gain = (0.95 / Math.max(0.06, m.peak * 1.2)) * 0.62 * Math.SQRT1_2;
        const turn = m.time * 0.03;
        const ct = Math.cos(turn),
          st = Math.sin(turn);
        const pts: [number, number][] = [];
        for (let i = 0; i < m.left.length; i += 2) {
          const mid = (m.left[i] + m.right[i]) * gain;
          const side = (m.left[i] - m.right[i]) * gain;
          pts.push([(ct * side - st * mid) / aspect, st * side + ct * mid]);
        }
        // A beam is brighter where it moves slowly, as on a real tube.
        const alphas: number[] = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const len = Math.hypot(
            ((pts[i + 1][0] - pts[i][0]) * g.W) / 2,
            ((pts[i + 1][1] - pts[i][1]) * g.H) / 2,
          );
          alphas.push(Math.min(1.2, 5 / (len + 2)) * (0.6 + 1.2 * m.onset));
        }
        lines.strip(pts, 1.3 * g.dpr, hsv(m.hue, 0.25 + 0.45 * m.hueAmt, 1), alphas);
        lines.flush(m.time);
      });
    },
  };
};
