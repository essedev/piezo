// G, Plexus: points in space joined by a line when close; the net breathes with the sound.
import { Lines } from "../lines";
import { hsv } from "../music";
import type { SceneFactory } from "./scene";

const COUNT = 230;
const BG = [0.003, 0.003, 0.005] as const;

export const plexus: SceneFactory = (g) => {
  const lines = new Lines(g);
  const points = Array.from({ length: COUNT }, (_, i) => {
    const z = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const r = 0.5 + Math.random() * 0.6;
    const s = Math.sqrt(1 - z * z);
    return { p: [s * Math.cos(a) * r, z * r, s * Math.sin(a) * r], v: [0, 0, 0], band: i % 32 };
  });
  let yaw = 0;
  return {
    look: { threshold: 0.25, bloom: 1.0, exposure: 1.2 },
    draw(m, dt) {
      const target = g.clearScene(BG);
      const radius = 0.95 + 0.4 * Math.min(1, m.level);
      points.forEach((q, i) => {
        const len = Math.hypot(q.p[0], q.p[1], q.p[2]) + 1e-4;
        const e = m.bands[q.band];
        for (let k = 0; k < 3; k++) {
          q.v[k] += Math.sin(m.time * (0.21 + 0.03 * k) + i * (1.3 + k)) * 0.06 * dt;
          q.v[k] += (-q.p[k] / len) * (len - radius) * 0.9 * dt;
          q.v[k] += (q.p[k] / len) * m.onset * (0.5 + 1.5 * e) * dt;
          q.v[k] *= Math.exp(-dt * 1.4);
          q.p[k] += q.v[k] * dt;
        }
      });
      yaw += dt * (0.05 + 0.12 * m.centroid);
      const aspect = g.W / g.H;
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        ct = Math.cos(0.32),
        st = Math.sin(0.32);
      const proj = points.map(({ p }) => {
        const x = cy * p[0] + sy * p[2];
        const z0 = -sy * p[0] + cy * p[2];
        const y = ct * p[1] - st * z0;
        const d = st * p[1] + ct * z0 + 3.2;
        return [(x * 2.4) / d / aspect, (y * 2.4) / d, d] as const;
      });
      const reach = 0.36 + 0.22 * Math.min(1, m.level);
      for (let i = 0; i < COUNT; i++) {
        for (let j = i + 1; j < COUNT; j++) {
          const a = points[i].p,
            b = points[j].p;
          const dd = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          if (dd >= reach) continue;
          const e = Math.max(m.bands[points[i].band], m.bands[points[j].band]);
          const alpha = Math.pow(1 - dd / reach, 1.6) * (0.18 + 1.1 * e + 0.8 * m.onset);
          const color = hsv(m.hue + (i % 5) * 0.02, 0.25 + 0.4 * m.hueAmt, 1);
          lines.strip(
            [
              [proj[i][0], proj[i][1]],
              [proj[j][0], proj[j][1]],
            ],
            0.9 * g.dpr,
            color,
            alpha,
          );
        }
      }
      const white = hsv(m.hue, 0.2, 1);
      points.forEach((q, i) => {
        const [x, y, d] = proj[i];
        const e = m.bands[q.band];
        lines.star(x, y, (0.006 + 0.014 * e) * (3.2 / d), white, 0.5 + 2 * e);
      });
      lines.flush(m.time);
      return target;
    },
  };
};
