import type { ParamSpec } from "@engine/piezo_engine";

const STEPS = 1000;
// With Shift held, dragging the whole slider width moves a tenth of the range.
const FINE = 0.1;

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

// Double click restores the default value; dragging with Shift held adjusts finely.
export function ParamSlider({ spec, value, onChange }: Props) {
  const fineDrag = (event: React.PointerEvent<HTMLInputElement>) => {
    if (!event.shiftKey) return;
    event.preventDefault();
    const input = event.currentTarget;
    input.setPointerCapture(event.pointerId);
    const width = input.getBoundingClientRect().width || 1;
    const startX = event.clientX;
    const startPosition = toPosition(spec, value);
    const move = (e: PointerEvent) => {
      const delta = ((e.clientX - startX) / width) * STEPS * FINE;
      const position = Math.min(STEPS, Math.max(0, startPosition + delta));
      onChange(toValue(spec, position));
    };
    const end = () => {
      input.removeEventListener("pointermove", move);
      input.removeEventListener("pointerup", end);
      input.removeEventListener("pointercancel", end);
    };
    input.addEventListener("pointermove", move);
    input.addEventListener("pointerup", end);
    input.addEventListener("pointercancel", end);
  };

  const fill = (toPosition(spec, value) / STEPS) * 100;
  return (
    <label className="flex flex-col gap-0.5">
      <span className="flex items-baseline justify-between gap-3 text-[11px]">
        <span className="text-ink-muted">{spec.label}</span>
        <span className="font-mono text-ink tabular-nums">{format(spec, value)}</span>
      </span>
      <input
        type="range"
        min={0}
        max={STEPS}
        step="any"
        value={toPosition(spec, value)}
        onChange={(event) => onChange(toValue(spec, Number(event.target.value)))}
        onDoubleClick={() => onChange(spec.default)}
        onPointerDown={fineDrag}
        style={{ "--fill": `${fill}%` } as React.CSSProperties}
        className="param-range w-full cursor-pointer"
      />
    </label>
  );
}
