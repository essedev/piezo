import type { Connection, IsValidConnection, OnDelete } from "@xyflow/react";
import { cableKey, type Patch } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import type { CableEdgeType } from "../components/cable-edge";
import type { ModuleNodeType } from "../components/module-node";

// Cables drawn and things deleted on the canvas, turned into operations on the patch.
export function useCanvasEdits(patch: Patch, apply: (ops: Operation[]) => void) {
  const onConnect = (c: Connection) => {
    if (!c.sourceHandle || !c.targetHandle) return;
    apply([
      {
        op: "connect",
        from: { module: c.source, port: c.sourceHandle },
        to: { module: c.target, port: c.targetHandle },
      },
    ]);
  };

  const isValidConnection: IsValidConnection = (c) => {
    if (!c.sourceHandle || !c.targetHandle) return false;
    const key = cableKey({
      from: { module: c.source, port: c.sourceHandle },
      to: { module: c.target, port: c.targetHandle },
    });
    return !patch.cables.some((cable) => cableKey(cable) === key);
  };

  // Cables first, then modules: removing a module would take its cables with it anyway.
  const onDelete: OnDelete<ModuleNodeType, CableEdgeType> = ({ nodes: removed, edges: cut }) => {
    const removedIds = new Set(removed.map((n) => n.id));
    const ops: Operation[] = [];
    for (const edge of cut) {
      const cable = patch.cables.find((c) => cableKey(c) === edge.id);
      if (cable && !removedIds.has(cable.from.module) && !removedIds.has(cable.to.module)) {
        ops.push({ op: "disconnect", from: cable.from, to: cable.to });
      }
    }
    for (const id of removedIds) ops.push({ op: "remove_module", id });
    apply(ops);
  };

  return { onConnect, isValidConnection, onDelete };
}
