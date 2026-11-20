// A, Cristallo: piezo's quartz with five shards around it, refracting the music.
import { CRYSTAL, FULL } from "../shaders";
import type { SceneFactory } from "./scene";

export const crystal: SceneFactory = (g) => {
  const program = g.program(FULL, CRYSTAL);
  return {
    look: { threshold: 0.75, bloom: 0.7, exposure: 1.1 },
    draw(m) {
      g.fullscreen(program, g.scene, m);
      return g.scene;
    },
  };
};
