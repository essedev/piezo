import { useEffect, useRef, useState } from "react";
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
        ref={(el) => void (paths.current[0] = el)}
        d={d}
        className="react-flow__edge-interaction cable-hit"
      />
      <path ref={(el) => void (paths.current[1] = el)} d={d} className="cable-shadow" />
      <path ref={(el) => void (paths.current[2] = el)} d={d} className="cable-body" />
      <Plug at={a} />
      <Plug at={b} />
    </g>
  );
}

// A plug seen from the front: colored sleeve, darker ring, the metal tip inside.
export function Plug({ at }: { at: Point }) {
  return (
    <g transform={`translate(${at.x} ${at.y})`} className="plug">
      <circle r={JACK_RADIUS - 1} className="plug-sleeve" />
      <circle r={JACK_RADIUS - 4} className="plug-ring" />
      <circle r={2} className="plug-tip" />
    </g>
  );
}
