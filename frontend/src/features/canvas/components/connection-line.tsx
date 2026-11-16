import type { ConnectionLineComponentProps } from "@xyflow/react";
import { CableStrands, JACK_RADIUS, Plug } from "./cable-edge";
import type { ModuleNodeType } from "./module-node";

// The cable while it is being patched: a loose curve from the jack to the pointer, already in
// the color of the signal of the jack it starts from (an output, or the input it was pulled
// from). Both ends leave straight down, toward the curve's control points, and the plugs lie
// that way.
export function ConnectionLine({
  fromX,
  fromY,
  toX,
  toY,
  fromNode,
  fromHandle,
}: ConnectionLineComponentProps<ModuleNodeType>) {
  const { spec } = fromNode.data;
  const ports = fromHandle.type === "source" ? spec.outputs : spec.inputs;
  const signal = ports.find((p) => p.id === fromHandle.id)?.signal;
  const a = { x: fromX, y: fromY - JACK_RADIUS };
  const sag = 30 + Math.hypot(toX - a.x, toY - a.y) * 0.25;
  const d = `M ${a.x} ${a.y} C ${a.x} ${a.y + sag}, ${toX} ${toY + sag}, ${toX} ${toY}`;
  return (
    <g className={`cable cable-dragging ${signal ? `signal-${signal}` : ""}`}>
      <CableStrands d={d} />
      <Plug at={a} angle={90} />
      <Plug at={{ x: toX, y: toY }} angle={90} input />
    </g>
  );
}
