import { useEffect, useRef } from "react";
import type { AudioEngine } from "../../../audio/audio-engine";

const CHANNELS = ["S", "D"];

// Reads the decaying peak written by the audio thread, once per frame, without re-rendering.
function useLevelBars(engine: AudioEngine) {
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
  return (channel: number) => (el: HTMLDivElement | null) => {
    bars.current[channel] = el;
  };
}

/** The output level of both channels, labelled S and D. */
export function LevelMeter({ engine }: { engine: AudioEngine }) {
  const bar = useLevelBars(engine);
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label="Livello di uscita">
      {CHANNELS.map((label, channel) => (
        <div key={label} className="flex items-center gap-2 font-mono text-[10px] text-ink-faint">
          <span className="w-2">{label}</span>
          <div className="h-1.5 flex-1 overflow-hidden bg-line">
            <div
              ref={bar(channel)}
              data-level={label}
              className="h-full origin-left bg-accent [transform:scaleX(0)]"
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The same level as two hairlines, small enough for the bar: decoration next to the status. */
export function MiniLevelMeter({ engine }: { engine: AudioEngine }) {
  const bar = useLevelBars(engine);
  return (
    <span aria-hidden className="flex w-7 flex-col gap-[3px]">
      {CHANNELS.map((label, channel) => (
        <span key={label} className="block h-[2px] overflow-hidden bg-line">
          <span
            ref={bar(channel)}
            data-level={label}
            className="block h-full origin-left bg-accent [transform:scaleX(0)]"
          />
        </span>
      ))}
    </span>
  );
}
