import { useEffect, useRef } from "react";
import { say } from "@engine/locale";
import type { AudioEngine } from "../../../audio/audio-engine";
import { useScreensaver } from "../hooks/use-screensaver";

interface Props {
  // On in Visualizza, the immersive view is on: armed when the audio runs too.
  enabled: boolean;
  immersive: boolean;
  engine: AudioEngine | null;
}

// The music-driven screensaver of the immersive view. While it shows, the engine analyses its
// output, the screen stays awake and the WebGL scenes (loaded only now) draw full window.
export function Screensaver({ enabled, immersive, engine }: Props) {
  const active = useScreensaver(enabled && immersive && engine !== null);
  if (!active || !engine) return null;
  return <Scenes engine={engine} />;
}

function Scenes({ engine }: { engine: AudioEngine }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let stopped = false;
    let stop = () => {};
    engine.setAnalysis(true);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    void import("../lib/runner")
      .then(({ startScreensaver }) => {
        if (stopped) return;
        stop = startScreensaver(element, () => engine.analysis(), calm).stop;
      })
      .catch((error: unknown) => console.error("screensaver failed to start", error));
    // The screen must not go to sleep under the scenes; the browser may refuse, then it may.
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => {
        if (stopped) void l.release();
        else lock = l;
      })
      .catch(() => {});
    return () => {
      stopped = true;
      stop();
      engine.setAnalysis(false);
      void lock?.release();
    };
  }, [engine]);

  return (
    <div className="screensaver fixed inset-0 z-50 cursor-none bg-black">
      <canvas
        ref={canvas}
        role="img"
        aria-label={say("Screensaver", "Salvaschermo")}
        className="block h-full w-full"
      />
    </div>
  );
}
