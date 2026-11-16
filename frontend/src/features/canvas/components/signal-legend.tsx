import { Panel } from "@xyflow/react";
import { SIGNALS } from "../../catalog/lib/characteristics";

// The key to the cable colors: a small companion of the minimap, at its left and on its bottom
// line (above it when the canvas is narrow). It fades with the minimap in immersive mode; both
// placements are in index.css.
export function SignalLegend() {
  return (
    <Panel
      position="bottom-right"
      aria-label="Colori dei cavi"
      className="signal-legend pointer-events-none grid gap-1 rounded-block border border-line bg-panel px-2 py-1.5 font-mono text-[9px] leading-[1.2] text-ink-muted"
    >
      {SIGNALS.map((signal) => (
        <span key={signal.id} className="flex items-center gap-1.5">
          <i className={`signal-key signal-${signal.id} h-1 w-3 rounded-[1px]`} />
          {signal.label}
        </span>
      ))}
    </Panel>
  );
}
