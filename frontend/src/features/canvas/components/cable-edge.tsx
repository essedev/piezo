import { useEffect, useRef, useState, type RefObject } from "react";
import type { Edge, EdgeProps } from "@xyflow/react";
import { Rope, type Point } from "../lib/rope";

// Handles report their bottom edge; plugs sit on the jack's center.
export const JACK_RADIUS = 9;

export type CableEdgeType = Edge<{ color: number }, "cable">;

const reducedMotion =
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// A patch cable: a simulated rope between two plugs, drawn over the modules. It swings when
// a module moves and comes to rest; the simulation runs only while the rope is moving.
export function CableEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  selected,
  data,
}: EdgeProps<CableEdgeType>) {
  const a: Point = { x: sourceX, y: sourceY - JACK_RADIUS };
  const b: Point = { x: targetX, y: targetY - JACK_RADIUS };
  const [rope] = useState(() => {
    const r = new Rope(a, b);
    r.settle();
    return r;
  });
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const frame = useRef(0);

  useEffect(() => {
    rope.setEnds(
      { x: sourceX, y: sourceY - JACK_RADIUS },
      { x: targetX, y: targetY - JACK_RADIUS },
    );
    const draw = () => {
      const d = rope.path();
      for (const p of paths.current) p?.setAttribute("d", d);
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
  }, [sourceX, sourceY, targetX, targetY, rope]);

  const color = `cable-c${data?.color ?? 0}`;
  const d = rope.path();
  return (
    <g className={`cable ${color} ${selected ? "cable-selected" : ""}`}>
      <path
        ref={(el) => void (paths.current[STRANDS.length] = el)}
        d={d}
        className="react-flow__edge-interaction cable-hit"
      />
      <CableStrands d={d} paths={paths} />
      <Plug at={a} />
      <Plug at={b} />
    </g>
  );
}

// A cable is drawn as stacked strokes on the same path, back to front: the shadow on the
// panel, a soft halo in its own color, the tube (dark rim, lit core, specular stripe) and
// the pulses that run from the output to the input while audio plays. Plain strokes, no
// filters: dozens of cables redraw every frame while they swing.
const STRANDS = [
  "cable-shadow",
  "cable-halo",
  "cable-glow",
  "cable-body",
  "cable-core",
  "cable-highlight",
  "cable-flow",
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

// A plug seen from the front: colored sleeve lit from the top left, darker ring, the metal
// tip inside with its own glint.
export function Plug({ at }: { at: Point }) {
  return (
    <g transform={`translate(${at.x} ${at.y})`} className="plug">
      <circle r={JACK_RADIUS + 1.5} className="plug-glow" />
      <circle r={JACK_RADIUS - 1} className="plug-sleeve" />
      <path d={SLEEVE_GLINT} className="plug-glint" />
      <circle r={JACK_RADIUS - 4} className="plug-ring" />
      <circle r={2} className="plug-tip" />
      <circle cx={-0.6} cy={-0.7} r={0.8} className="plug-tip-glint" />
    </g>
  );
}

// An arc along the upper left of the sleeve, where the light from above catches it.
const GLINT_RADIUS = JACK_RADIUS - 2.5;
const SLEEVE_GLINT = arc(GLINT_RADIUS, 200, 290);

function arc(r: number, fromDeg: number, toDeg: number): string {
  const at = (deg: number) => {
    const t = (deg * Math.PI) / 180;
    return `${(r * Math.cos(t)).toFixed(2)} ${(r * Math.sin(t)).toFixed(2)}`;
  };
  return `M ${at(fromDeg)} A ${r} ${r} 0 0 1 ${at(toDeg)}`;
}
