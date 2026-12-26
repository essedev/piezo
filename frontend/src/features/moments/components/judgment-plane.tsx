import { useRef } from "react";
import { say } from "@engine/locale";
import { describePoint, nudged, pointAt, type Point } from "../lib/judgment";

interface Props {
  value: Point | null;
  onChange: (point: Point) => void;
  // Earlier judgments of the moment, faint, for comparison.
  past: Point[];
}

/**
 * Valence across (unpleasant to pleasant), arousal up (calm to agitated): a click or a drag
 * places the point, the arrows move it (Shift for fine steps).
 */
export function JudgmentPlane({ value, onChange, past }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const place = (event: React.PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    onChange(pointAt(event.clientX - box.left, event.clientY - box.top, box.width, box.height));
  };
  const at = (p: Point) => ({ left: `${(p.valence + 1) * 50}%`, top: `${(1 - p.arousal) * 50}%` });
  return (
    <div className="flex flex-col gap-1">
      <span className="text-center font-mono text-[10px] tracking-[0.08em] text-ink-faint uppercase">
        {say("agitated", "agitato")}
      </span>
      <div className="flex items-center gap-2">
        <span className="w-16 text-right font-mono text-[10px] tracking-[0.08em] text-ink-faint uppercase">
          {say("unpleasant", "spiacevole")}
        </span>
        <div
          ref={ref}
          role="slider"
          tabIndex={0}
          aria-label={say("Valence and arousal", "Valenza e attivazione")}
          aria-valuetext={
            value
              ? say(
                  `${describePoint(value)}: valence ${value.valence}, arousal ${value.arousal}`,
                  `${describePoint(value)}: valenza ${value.valence}, attivazione ${value.arousal}`,
                )
              : say("no point", "nessun punto")
          }
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            place(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) place(event);
          }}
          onKeyDown={(event) => {
            const next = nudged(value ?? { valence: 0, arousal: 0 }, event.key, event.shiftKey);
            if (!next) return;
            event.preventDefault();
            onChange(next);
          }}
          className="judgment-plane relative size-52 shrink-0 cursor-crosshair touch-none rounded-block border border-line sm:size-60"
        >
          {past.map((p, i) => (
            <span
              key={i}
              aria-hidden
              style={at(p)}
              className="judgment-past absolute size-1.5 -translate-1/2 rounded-full"
            />
          ))}
          {value && (
            <span
              aria-hidden
              style={at(value)}
              className="judgment-point absolute size-3 -translate-1/2 rounded-full"
            />
          )}
        </div>
        <span className="w-16 font-mono text-[10px] tracking-[0.08em] text-ink-faint uppercase">
          {say("pleasant", "piacevole")}
        </span>
      </div>
      <span className="text-center font-mono text-[10px] tracking-[0.08em] text-ink-faint uppercase">
        {say("calm", "calmo")}
      </span>
    </div>
  );
}
