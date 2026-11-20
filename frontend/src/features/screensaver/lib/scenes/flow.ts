// F, Flusso: particles following a field of directions across the screen, with long trails.
import { FLOW_DRAW_VS, FLOW_UPDATE, PART_DRAW_FS, PART_FAKE_FS } from "../shaders";
import { Particles } from "./particles";
import type { SceneFactory } from "./scene";

const COUNT = 60000;

export const flow: SceneFactory = (g) => {
  const gl = g.gl;
  const update = g.program(FLOW_UPDATE, PART_FAKE_FS, ["oPos"]);
  const draw = g.program(FLOW_DRAW_VS, PART_DRAW_FS);
  const particles = new Particles(g, COUNT, [3], () => {
    const data = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      data.set([(Math.random() * 2 - 1) * 1.8, Math.random() * 2 - 1, Math.random()], i * 3);
    }
    return data;
  });
  return {
    look: { threshold: 0.18, bloom: 0.8, exposure: 1.5 },
    draw(m, dt) {
      particles.advance(update, m, (u) => {
        gl.uniform1f(u.uDt, Math.min(dt, 0.05));
        gl.uniform1f(u.uAspect, g.W / g.H);
      });
      return g.withTrails(0.965 - 0.03 * m.onset, () => {
        gl.useProgram(draw.p);
        g.setMusic(draw, m);
        gl.uniform1f(draw.u.uAspect, g.W / g.H);
        gl.uniform1f(draw.u.uDpr, g.dpr);
        particles.drawPoints();
      });
    },
  };
};
