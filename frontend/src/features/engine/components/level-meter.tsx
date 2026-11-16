import { useEffect, useRef } from "react";
import type { AudioEngine } from "../../../audio/audio-engine";

// Reads the decaying peak written by the audio thread, once per frame, without re-rendering.
export function LevelMeter({ engine }: { engine: AudioEngine }) {
  const bars = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      engine.levels().forEach((peak, channel) => {
        const bar = bars.current[channel];
        if (bar) bar.style.transform = `scaleX(${Math.min(1, peak)})`;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine]);

  return (
    <div className="flex w-32 flex-col gap-1" aria-label="Livello di uscita">
      {["S", "D"].map((label, channel) => (
        <div key={label} className="flex items-center gap-2 font-mono text-[9px] text-ink-faint">
          <span className="w-2">{label}</span>
          <div className="h-1 flex-1 overflow-hidden bg-line">
            <div
              ref={(el) => {
                bars.current[channel] = el;
              }}
              data-level={label}
              className="h-full origin-left scale-x-0 bg-accent"
            />
          </div>
        </div>
      ))}
    </div>
  );
}
