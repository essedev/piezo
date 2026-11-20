// Runs the screensaver on a canvas: the scenes in turn, each for SCENE_S seconds with a fade to
// black between them, fed every frame by the engine's analysis of the output. Loaded only when
// the screensaver starts, so the page does not carry the WebGL code otherwise.
import { Gl } from "./gl";
import { Music } from "./music";
import { crystal } from "./scenes/crystal";
import { field } from "./scenes/field";
import { flow } from "./scenes/flow";
import { lissajous } from "./scenes/lissajous";
import { plexus } from "./scenes/plexus";
import { ridges } from "./scenes/ridges";
import type { Scene, SceneFactory } from "./scenes/scene";

const SCENE_S = 90;
const FADE_S = 1.2;
// The order of the turn: the calm ones open, the busier ones in between.
const FACTORIES: SceneFactory[] = [flow, crystal, ridges, field, plexus, lissajous];

export interface Running {
  stop(): void;
}

/**
 * Starts the screensaver. `read` gives the analysis of the output (audio/analysis.ts); `calm`
 * slows everything down, for those who asked the system to reduce motion.
 */
export function startScreensaver(
  canvas: HTMLCanvasElement,
  read: () => Float32Array,
  calm: boolean,
): Running {
  const g = new Gl(canvas);
  const music = new Music(calm);
  // Scenes are built when first shown: each holds its own buffers and programs.
  const built = new Map<number, Scene>();
  const scene = (i: number) => {
    let s = built.get(i);
    if (!s) {
      s = FACTORIES[i](g);
      built.set(i, s);
    }
    return s;
  };
  let index = Math.floor(Math.random() * FACTORIES.length);
  let shown = 0;
  let frame = 0;
  let last = performance.now();
  let lost = false;
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);

  const tick = (now: number) => {
    if (lost) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    shown += dt;
    if (shown > SCENE_S) {
      shown = 0;
      index = (index + 1) % FACTORIES.length;
    }
    music.update(read(), dt);
    g.resize();
    const current = scene(index);
    const picture = current.draw(music, dt);
    const fade = Math.min(1, shown / FADE_S, (SCENE_S - shown) / FADE_S);
    g.finish(picture, current.look, music.time, Math.max(0, fade));
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    stop() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", onLost);
      g.gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
