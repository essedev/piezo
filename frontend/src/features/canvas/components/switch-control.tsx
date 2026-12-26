import { say } from "@engine/locale";
import type { ParamSpec } from "@engine/piezo_engine";

interface Props {
  spec: ParamSpec;
  value: number;
  onChange: (value: number) => void;
}

// An on/off parameter as a flat toggle with a light: same footprint as a knob.
export function SwitchControl({ spec, value, onChange }: Props) {
  const on = value >= 0.5;
  return (
    <div className="flex w-[60px] flex-col items-center gap-1">
      <span className="flex h-[18px] w-full items-end justify-center text-center font-mono text-[8px] leading-[9px] tracking-[0.04em] break-words text-device-print uppercase">
        {spec.label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={spec.label}
        onClick={() => onChange(on ? 0 : 1)}
        className={`switch flex h-[34px] w-7 cursor-pointer flex-col items-center justify-start rounded-[3px] border border-device-edge bg-panel-head p-1 ${on ? "switch-on" : ""}`}
      >
        <span className="switch-light size-2 rounded-full" />
      </button>
      <span className="font-mono text-[9.5px] text-device-ink">{on ? say("yes", "sì") : "no"}</span>
    </div>
  );
}
