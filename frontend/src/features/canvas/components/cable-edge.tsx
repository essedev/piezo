import { BaseEdge, type EdgeProps } from "@xyflow/react";

// A patch cable: it leaves and enters the jacks horizontally and sags under its own weight.
export function CableEdge({ id, sourceX, sourceY, targetX, targetY, selected }: EdgeProps) {
  const reach = Math.max(40, Math.abs(targetX - sourceX) * 0.4);
  const sag = Math.min(140, 25 + Math.hypot(targetX - sourceX, targetY - sourceY) * 0.12);
  const path =
    `M ${sourceX} ${sourceY} ` +
    `C ${sourceX + reach} ${sourceY + sag}, ${targetX - reach} ${targetY + sag}, ` +
    `${targetX} ${targetY}`;
  return (
    <BaseEdge
      id={id}
      path={path}
      interactionWidth={18}
      className={selected ? "cable cable-selected" : "cable"}
    />
  );
}
