import type { ConnectionLineComponentProps } from "@xyflow/react";
import { CableStrands, JACK_RADIUS, Plug } from "./cable-edge";

// The cable while it is being patched: a loose curve from the jack to the pointer. Both ends
// leave straight down, toward the curve's control points, and the plugs lie that way.
export function ConnectionLine({ fromX, fromY, toX, toY }: ConnectionLineComponentProps) {
  const a = { x: fromX, y: fromY - JACK_RADIUS };
  const sag = 30 + Math.hypot(toX - a.x, toY - a.y) * 0.25;
  const d = `M ${a.x} ${a.y} C ${a.x} ${a.y + sag}, ${toX} ${toY + sag}, ${toX} ${toY}`;
  return (
    <g className="cable cable-dragging">
      <CableStrands d={d} />
      <Plug at={a} angle={90} />
      <Plug at={{ x: toX, y: toY }} angle={90} input />
    </g>
  );
}
