import { useRef } from "react";
import type { ParamSpec } from "@engine/piezo_engine";
import { formatValue, fromNormalized, snap, toNormalized } from "../lib/param-scale";

const SIZE = 34;
const SWEEP = 270; // degrees of travel, centered at the top
const DRAG_PX = 180; // vertical pixels for the full range
const FINE = 0.1; // with Shift held

function polar(t: number, radius: number): [number, number] {
  const angle = ((-SWEEP / 2 + SWEEP * t - 90) * Math.PI) / 180;
  return [SIZE / 2 + radius * Math.cos(angle), SIZE / 2 + radius * Math.sin(angle)];
}

function arc(from: number, to: number, radius: number): string {
  const [x0, y0] = polar(from, radius);
  const [x1, y1] = polar(to, radius);
  const large = (to - from) * SWEEP > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${radius} ${radius} 0 ${large} 1 ${x1} ${y1}`;
}

interface Props {
  spec: ParamSpec;
  value: number;
  // How far the cables into the parameter move it, in knob travel; undefined without cables.
  modulation?: number;
  onChange: (value: number) => void;
}

// A flat knob: drag up or down (Shift for fine), arrows from the keyboard, double click for
// the default. Label above, value always visible below. A parameter moved by cables shows how
// far, as an inner ring from the knob's position in the signal's color.
export function Knob({ spec, value, modulation, onChange }: Props) {
  const drag = useRef<{ y: number; t: number } | null>(null);
  const t = toNormalized(spec, value);
  const [px, py] = polar(t, SIZE / 2 - 9);
  const [cx, cy] = polar(t, SIZE / 2 - 15);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, t };
  };
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return;
    const scale = event.shiftKey ? FINE : 1;
    // Restart the reference on every move, so pressing Shift mid-drag does not jump.
    const next = drag.current.t + ((drag.current.y - event.clientY) / DRAG_PX) * scale;
    drag.current = { y: event.clientY, t: Math.min(1, Math.max(0, next)) };
    const value = snap(spec, fromNormalized(spec, drag.current.t));
    if (value !== snap(spec, fromNormalized(spec, t)) || spec.step < 1) onChange(value);
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    // Whole-step parameters move one step per press, the others by a slice of the range. On a
    // logarithmic knob one step (1 Hz) is a sliver of the travel that snaps back to where it
    // was: it moves by slices too.
    const whole = spec.step >= 1 && spec.scale !== "log" ? spec.step / (spec.max - spec.min) : 0;
    const step = whole || (event.shiftKey ? 0.001 : 0.01);
    const moves: Record<string, number> = {
      ArrowUp: t + step,
      ArrowRight: t + step,
      ArrowDown: t - step,
      ArrowLeft: t - step,
      Home: 0,
      End: 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    event.stopPropagation(); // arrows must not reach the computer keyboard or the canvas
    onChange(snap(spec, fromNormalized(spec, moves[event.key])));
  };

  return (
    <div className="flex w-[60px] flex-col items-center gap-1">
      <span className="flex h-[18px] w-full items-end justify-center text-center font-mono text-[8px] leading-[9px] tracking-[0.04em] break-words text-device-print uppercase">
        {spec.label}
      </span>
      <svg
        width={SIZE}
        height={SIZE}
        role="slider"
        tabIndex={0}
        aria-label={spec.label}
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuenow={value}
        aria-valuetext={formatValue(spec, value)}
        className="knob cursor-ns-resize touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => onChange(spec.default)}
        onKeyDown={onKeyDown}
      >
        <path d={arc(0, 1, SIZE / 2 - 2)} className="knob-track" />
        {t > 0.001 && <path d={arc(0, t, SIZE / 2 - 2)} className="knob-value" />}
        {modulation !== undefined && <ModulationRing t={t} amount={modulation} />}
        <circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2 - 6} className="knob-cap" />
        <line x1={cx} y1={cy} x2={px} y2={py} className="knob-pointer" />
      </svg>
      <span className="font-mono text-[9.5px] whitespace-nowrap text-device-ink tabular-nums">
        {formatValue(spec, value)}
      </span>
    </div>
  );
}

// The reach of the cables: from the knob's position, forward for a positive depth and back for
// a negative one, as far as the travel goes.
function ModulationRing({ t, amount }: { t: number; amount: number }) {
  const end = Math.min(1, Math.max(0, t + amount));
  const [from, to] = end >= t ? [t, end] : [end, t];
  if (to - from < 0.005) return null;
  return <path d={arc(from, to, SIZE / 2 - 4.5)} className="knob-mod" />;
}
