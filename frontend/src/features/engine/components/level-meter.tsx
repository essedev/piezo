import { useEffect, useRef } from "react";
import { say } from "@engine/locale";
import type { AudioEngine } from "../../../audio/audio-engine";

const channels = () => [
  { id: "left", label: say("L", "S") },
  { id: "right", label: say("R", "D") },
];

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

/** The output level of both channels, left and right. */
export function LevelMeter({ engine }: { engine: AudioEngine }) {
  const bar = useLevelBars(engine);
  return (
    <div
      className="flex flex-col gap-1.5"
      role="group"
      aria-label={say("Output level", "Livello di uscita")}
    >
      {channels().map(({ id, label }, channel) => (
        <div key={id} className="flex items-center gap-2 font-mono text-[10px] text-ink-faint">
          <span className="w-2">{label}</span>
          <div className="h-1.5 flex-1 overflow-hidden bg-line">
            <div
              ref={bar(channel)}
              data-level={id}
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
      {channels().map(({ id }, channel) => (
        <span key={id} className="block h-[2px] overflow-hidden bg-line">
          <span
            ref={bar(channel)}
            data-level={id}
            className="block h-full origin-left bg-accent [transform:scaleX(0)]"
          />
        </span>
      ))}
    </span>
  );
}
