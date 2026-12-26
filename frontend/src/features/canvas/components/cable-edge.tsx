import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Edge, EdgeProps } from "@xyflow/react";
import { say } from "@engine/locale";
import type { SignalKind } from "@engine/piezo_engine";
import { useLocale } from "../../../lib/locale";
import { useCableRopes } from "../hooks/use-replug";
import { AMOUNT_DRAG_PX, clampAmount, formatAmount } from "../lib/param-cables";
import type { Rope, Point } from "../lib/rope";

// Handles report their bottom edge; plugs sit on the jack's center.
export const JACK_RADIUS = 9;

// The signal the cable carries, from its source output; unknown only for a broken patch. A
// cable into a parameter has its depth, and the way to change it.
export type CableEdgeType = Edge<
  {
    signal: SignalKind | undefined;
    // Silenced while the user isolates other parts of the patch: listening, not the patch.
    silenced?: boolean;
    amount?: number;
    onAmount?: (key: string, amount: number) => void;
  },
  "cable"
>;

const reducedMotion =
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// A patch cable: a simulated rope between two plugs, drawn over the modules. It swings when
// a module moves and comes to rest. Its rope is the canvas's, kept by cable key: pulled out of
// its input, the same rope goes on hanging from the pointer (see the connection line).
export function CableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  selected,
  data,
}: EdgeProps<CableEdgeType>) {
  // React Flow renders an edge again only when its data changes, not with the page.
  useLocale();
  const ropes = useCableRopes();
  const a: Point = { x: sourceX, y: sourceY - JACK_RADIUS };
  const b: Point = { x: targetX, y: targetY - JACK_RADIUS };
  const [rope] = useState(() => ropes.ropeFor(id, a, b));
  useEffect(() => {
    ropes.attach(id, rope);
    return () => ropes.detach(id, rope);
  }, [ropes, id, rope]);

  const signal = data?.signal ? `signal-${data.signal}` : "";
  return (
    <g
      className={`cable ${signal} ${selected ? "cable-selected" : ""} ${data?.silenced ? "cable-silenced" : ""}`}
    >
      <HangingCable rope={rope} a={a} b={b} hit />
      {data?.amount !== undefined && data.onAmount && (
        <AmountLabel at={b} amount={data.amount} onChange={(v) => data.onAmount?.(id, v)} />
      )}
    </g>
  );
}

const LABEL_WIDTH = 34;
const LABEL_HEIGHT = 14;

// The depth of a cable into a parameter, beside its plug: drag up or down to change it (Shift
// for fine), arrow keys a hundredth at a time. Kept out of the canvas's pan and of selecting
// the cable.
function AmountLabel({
  at,
  amount,
  onChange,
}: {
  at: Point;
  amount: number;
  onChange: (amount: number) => void;
}) {
  const drag = useRef<{ y: number; amount: number } | null>(null);
  const onPointerDown = (event: PointerEvent<SVGGElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, amount };
  };
  const onPointerMove = (event: PointerEvent<SVGGElement>) => {
    if (!drag.current) return;
    const scale = event.shiftKey ? 0.1 : 1;
    const next = drag.current.amount + ((drag.current.y - event.clientY) / AMOUNT_DRAG_PX) * scale;
    drag.current = { y: event.clientY, amount: next };
    const value = clampAmount(next);
    if (value !== amount) onChange(value);
  };
  const stop = () => {
    drag.current = null;
  };
  return (
    <g
      transform={`translate(${at.x + 12} ${at.y - LABEL_HEIGHT / 2})`}
      className="amount-label nodrag nopan"
      role="slider"
      tabIndex={0}
      aria-label={say("Modulation depth", "Profondità della modulazione")}
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={amount}
      aria-valuetext={formatAmount(amount)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        const step = { ArrowUp: 0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowLeft: -0.01 }[
          event.key
        ];
        if (step === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        onChange(clampAmount(amount + step * (event.shiftKey ? 10 : 1)));
      }}
    >
      <title>{say("Depth: drag up or down", "Profondità: trascina in su o in giù")}</title>
      <rect width={LABEL_WIDTH} height={LABEL_HEIGHT} rx={3} className="amount-label-plate" />
      <text x={LABEL_WIDTH / 2} y={LABEL_HEIGHT / 2} className="amount-label-text">
        {formatAmount(amount)}
      </text>
    </g>
  );
}

// A rope hanging between two plugs, redrawn every frame while it moves; the simulation runs
// only until it comes to rest. With `hit`, a wide invisible stroke takes clicks for the edge.
export function HangingCable({
  rope,
  a,
  b,
  hit = false,
}: {
  rope: Rope;
  a: Point;
  b: Point;
  hit?: boolean;
}) {
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const plugs = useRef<(SVGGElement | null)[]>([]);
  const frame = useRef(0);

  useEffect(() => {
    rope.setEnds({ x: a.x, y: a.y }, { x: b.x, y: b.y });
    const draw = () => {
      const d = rope.path();
      for (const p of paths.current) p?.setAttribute("d", d);
      plugs.current[0]?.setAttribute("transform", plugTurn(rope.endAngle("start"), false));
      plugs.current[1]?.setAttribute("transform", plugTurn(rope.endAngle("end"), true));
    };
    if (reducedMotion) {
      rope.settle();
      draw();
      return;
    }
    cancelAnimationFrame(frame.current);
    const tick = () => {
      const moving = rope.step();
      draw();
      if (moving) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [a.x, a.y, b.x, b.y, rope]);

  const d = rope.path();
  return (
    <>
      {hit && (
        <path
          ref={(el) => void (paths.current[STRANDS.length] = el)}
          d={d}
          className="react-flow__edge-interaction cable-hit"
        />
      )}
      <CableStrands d={d} paths={paths} />
      <Plug at={a} angle={rope.endAngle("start")} turn={(el) => void (plugs.current[0] = el)} />
      <Plug at={b} angle={rope.endAngle("end")} input turn={(el) => void (plugs.current[1] = el)} />
    </>
  );
}

// A cable is a flat ribbon of two conductors in one solid color, its signal's: a hairline
// darker groove between the conductors and the shadow on the canvas are all that tell its
// shape. Strokes on the same path, back to front: shadow, the halo that marks hover and
// selection, the ribbon, the pulses that run from the output to the input while audio plays,
// the groove. Plain strokes, no filters: dozens of cables redraw every frame while they swing.
const STRANDS = [
  "cable-shadow",
  "cable-halo",
  "cable-ribbon",
  "cable-flow",
  "cable-groove",
] as const;

// The strokes of a cable; with `paths`, each one registers itself to follow the rope.
export function CableStrands({
  d,
  paths,
}: {
  d: string;
  paths?: RefObject<(SVGPathElement | null)[]>;
}) {
  return STRANDS.map((strand, i) => (
    <path
      key={strand}
      ref={paths ? (el) => void (paths.current[i] = el) : undefined}
      d={d}
      className={strand}
    />
  ));
}

// The plug's size: a small cap a little wider than the ribbon, lying along the cable.
const PLUG_HALF_WIDTH = 5;
const PLUG_BACK = 5.5;
const PLUG_LENGTH = 13;

// Turns a plug to lie along the cable. The input end looks back along it, so it is mirrored
// to keep the cap's two sides on the same sides of the ribbon.
function plugTurn(angle: number, input: boolean): string {
  return `rotate(${angle.toFixed(1)})${input ? " scale(1 -1)" : ""}`;
}

// A plug seen from above: a small cap in the cable's color, turned along the cable, with the
// jack's hole as a dot in the middle. `turn` receives the group that rotates, for the rope to
// turn it while it swings.
export function Plug({
  at,
  angle,
  input = false,
  turn,
}: {
  at: Point;
  angle: number;
  input?: boolean;
  turn?: (el: SVGGElement | null) => void;
}) {
  return (
    <g transform={`translate(${at.x} ${at.y})`} className="plug">
      <g ref={turn} transform={plugTurn(angle, input)}>
        <rect
          x={-PLUG_BACK}
          y={-PLUG_HALF_WIDTH}
          width={PLUG_LENGTH}
          height={PLUG_HALF_WIDTH * 2}
          rx={3}
          className="plug-cap"
        />
        <circle r={1.2} className="plug-hole" />
      </g>
    </g>
  );
}
