import { Panel } from "@xyflow/react";
import { read, say } from "@engine/locale";
import { SIGNALS } from "../../catalog/lib/characteristics";

// The key to the cable colors: a strip on top of the minimap, as wide as it, so the two read as
// one block. It fades with the minimap in immersive mode; the placement is in index.css.
export function SignalLegend() {
  return (
    <Panel
      position="bottom-right"
      aria-label={say("Cable colors", "Colori dei cavi")}
      className="signal-legend pointer-events-none flex items-center justify-between rounded-block border border-line bg-panel px-2.5 py-1.5 font-mono text-[9px] leading-none text-ink-muted"
    >
      {SIGNALS.map((signal) => (
        <span key={signal.id} className="flex items-center gap-1.5">
          <i className={`signal-key signal-${signal.id} h-1 w-3 rounded-[1px]`} />
          {read(signal.label)}
        </span>
      ))}
    </Panel>
  );
}
