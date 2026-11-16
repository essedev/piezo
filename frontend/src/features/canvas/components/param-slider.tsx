import type { ParamSpec } from "@engine/piezo_engine";

const STEPS = 1000;

// Slider position (0..STEPS) to value and back, logarithmic where the parameter asks for it.
function toValue(spec: ParamSpec, position: number): number {
  const t = position / STEPS;
  if (spec.scale === "log" && spec.min > 0) return spec.min * (spec.max / spec.min) ** t;
  return spec.min + (spec.max - spec.min) * t;
}

function toPosition(spec: ParamSpec, value: number): number {
  const t =
    spec.scale === "log" && spec.min > 0
      ? Math.log(value / spec.min) / Math.log(spec.max / spec.min)
      : (value - spec.min) / (spec.max - spec.min);
  return Math.round(Math.min(1, Math.max(0, t)) * STEPS);
}

function format(spec: ParamSpec, value: number): string {
  const size = Math.abs(value);
  // Three significant digits at most, so 5 ms reads 0.005 and not 0.00.
  const digits = size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 || size === 0 ? 2 : 3;
  return spec.unit ? `${value.toFixed(digits)} ${spec.unit}` : value.toFixed(digits);
}

interface Props {
  spec: ParamSpec;
  value: number;
  onChange: (value: number) => void;
}

// Double click restores the default value.
export function ParamSlider({ spec, value, onChange }: Props) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="flex justify-between gap-3">
        <span className="text-ink-muted">{spec.label}</span>
        <span className="font-mono text-ink tabular-nums">{format(spec, value)}</span>
      </span>
      <input
        type="range"
        min={0}
        max={STEPS}
        value={toPosition(spec, value)}
        onChange={(event) => onChange(toValue(spec, Number(event.target.value)))}
        onDoubleClick={() => onChange(spec.default)}
        className="w-full cursor-pointer accent-brass"
      />
    </label>
  );
}
