import type { ConnectionLineComponentProps } from "@xyflow/react";
import { useCableRopes } from "../hooks/use-replug";
import { CableStrands, HangingCable, Plug } from "./cable-edge";
import type { CanvasNode } from "../hooks/use-flow-elements";
import type { ModuleNodeData } from "./module-node";

// The cable while it is being patched, already in the color of the signal of the jack it
// starts from (an output, or the input it was pulled from). A cable pulled out of its input by
// the plug keeps its rope, hanging from the output to the pointer. A new one is a loose curve:
// both ends leave straight down, toward the curve's control points, and the plugs lie that way.
export function ConnectionLine({
  fromX,
  fromY,
  toX,
  toY,
  fromNode,
  fromHandle,
}: ConnectionLineComponentProps<CanvasNode>) {
  const held = useCableRopes().held;
  // Only modules have jacks: a frame never starts a cable.
  const spec = fromNode.type === "module" ? (fromNode.data as ModuleNodeData).spec : undefined;
  const ports = (fromHandle.type === "source" ? spec?.outputs : spec?.inputs) ?? [];
  const signal = ports.find((p) => p.id === fromHandle.id)?.signal;
  // Unlike an edge's ends, the line's are the jacks' centers, where the plugs sit; near a jack
  // that takes it the end snaps there.
  const a = { x: fromX, y: fromY };
  const b = { x: toX, y: toY };
  const className = `cable cable-dragging ${signal ? `signal-${signal}` : ""}`;
  if (held) {
    return (
      <g className={className}>
        <HangingCable rope={held} a={a} b={b} />
      </g>
    );
  }
  const sag = 30 + Math.hypot(b.x - a.x, b.y - a.y) * 0.25;
  const d = `M ${a.x} ${a.y} C ${a.x} ${a.y + sag}, ${b.x} ${b.y + sag}, ${b.x} ${b.y}`;
  return (
    <g className={className}>
      <CableStrands d={d} />
      <Plug at={a} angle={90} />
      <Plug at={b} angle={90} input />
    </g>
  );
}
