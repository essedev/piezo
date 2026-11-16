import { BaseEdge, type EdgeProps } from "@xyflow/react";

// A patch cable: it leaves and enters the jacks horizontally, with a slight sag.
export function CableEdge({ id, sourceX, sourceY, targetX, targetY, selected }: EdgeProps) {
  const reach = Math.max(32, Math.abs(targetX - sourceX) * 0.45);
  const sag = Math.min(60, 10 + Math.hypot(targetX - sourceX, targetY - sourceY) * 0.06);
  const path =
    `M ${sourceX} ${sourceY} ` +
    `C ${sourceX + reach} ${sourceY + sag}, ${targetX - reach} ${targetY + sag}, ` +
    `${targetX} ${targetY}`;
  return (
    <BaseEdge
      id={id}
      path={path}
      interactionWidth={16}
      className={selected ? "cable cable-selected" : "cable"}
    />
  );
}
