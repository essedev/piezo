import type { ConnectionLineComponentProps } from "@xyflow/react";
import { JACK_RADIUS, Plug } from "./cable-edge";

// The cable while it is being patched: a loose curve from the jack to the pointer.
export function ConnectionLine({ fromX, fromY, toX, toY }: ConnectionLineComponentProps) {
  const a = { x: fromX, y: fromY - JACK_RADIUS };
  const sag = 30 + Math.hypot(toX - a.x, toY - a.y) * 0.25;
  const d = `M ${a.x} ${a.y} C ${a.x} ${a.y + sag}, ${toX} ${toY + sag}, ${toX} ${toY}`;
  return (
    <g className="cable cable-dragging">
      <path d={d} className="cable-shadow" />
      <path d={d} className="cable-body" />
      <Plug at={a} />
      <Plug at={{ x: toX, y: toY }} />
    </g>
  );
}
