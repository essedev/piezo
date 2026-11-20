import type { Gl, Look, Target } from "../gl";
import type { Music } from "../music";

/** One picture of the screensaver: draws a frame and says how to finish it. */
export interface Scene {
  look: Look;
  draw(m: Music, dt: number): Target;
}

/** Builds a scene on the shared WebGL frame. */
export type SceneFactory = (g: Gl) => Scene;
