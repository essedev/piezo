// C, Campo: particles on a breathing shell in a flow, pushed by the bands, scattered by attacks.
import { PART_DRAW_FS, PART_DRAW_VS, PART_FAKE_FS, PART_UPDATE } from "../shaders";
import { Particles } from "./particles";
import type { SceneFactory } from "./scene";

const COUNT = 131072;

export const field: SceneFactory = (g) => {
  const gl = g.gl;
  const update = g.program(PART_UPDATE, PART_FAKE_FS, ["oPos", "oVel"]);
  const draw = g.program(PART_DRAW_VS, PART_DRAW_FS);
  const particles = new Particles(g, COUNT, [3, 3], (attribute) => {
    const data = new Float32Array(COUNT * 3);
    if (attribute === 1) return data;
    for (let i = 0; i < COUNT; i++) {
      const z = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = 0.6 + Math.random() * 0.4;
      const s = Math.sqrt(1 - z * z);
      data.set([s * Math.cos(a) * r, z * r, s * Math.sin(a) * r], i * 3);
    }
    return data;
  });
  return {
    look: { threshold: 0.25, bloom: 0.9, exposure: 1.4 },
    draw(m, dt) {
      particles.advance(update, m, (u) => gl.uniform1f(u.uDt, Math.min(dt, 0.05)));
      return g.withTrails(0.86 + 0.08 * (1 - Math.min(1, m.level)), () => {
        gl.useProgram(draw.p);
        g.setMusic(draw, m);
        gl.uniform1f(draw.u.uAspect, g.W / g.H);
        gl.uniform1f(draw.u.uDpr, g.dpr);
        particles.drawPoints();
      });
    },
  };
};
