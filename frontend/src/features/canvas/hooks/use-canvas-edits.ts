import type { Connection, IsValidConnection, OnDelete } from "@xyflow/react";
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, type Patch } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import type { CableEdgeType } from "../components/cable-edge";
import { frameIdOf } from "../lib/frames";
import type { CanvasNode } from "./use-flow-elements";
import { NEW_AMOUNT, isParamEnd } from "../lib/param-cables";

// Cables drawn and things deleted on the canvas, turned into operations on the patch.
export function useCanvasEdits(patch: Patch, catalog: Catalog, apply: (ops: Operation[]) => void) {
  // A cable dropped on a parameter's jack starts at a quarter of the knob's travel.
  const onConnect = (c: Connection) => {
    if (!c.sourceHandle || !c.targetHandle) return;
    const to = { module: c.target, port: c.targetHandle };
    const from = { module: c.source, port: c.sourceHandle };
    const amount = isParamEnd(patch, catalog, to) ? { amount: NEW_AMOUNT } : {};
    apply([{ op: "connect", from, to, ...amount }]);
  };

  const isValidConnection: IsValidConnection = (c) => {
    if (!c.sourceHandle || !c.targetHandle) return false;
    const key = cableKey({
      from: { module: c.source, port: c.sourceHandle },
      to: { module: c.target, port: c.targetHandle },
    });
    return !patch.cables.some((cable) => cableKey(cable) === key);
  };

  // Cables first, then modules: removing a module would take its cables with it anyway. A
  // frame goes alone: the modules inside it stay.
  const onDelete: OnDelete<CanvasNode, CableEdgeType> = ({ nodes: removed, edges: cut }) => {
    const frames = removed.flatMap((n) => frameIdOf(n.id) ?? []);
    const removedIds = new Set(removed.filter((n) => !frameIdOf(n.id)).map((n) => n.id));
    const ops: Operation[] = [];
    for (const edge of cut) {
      const cable = patch.cables.find((c) => cableKey(c) === edge.id);
      if (cable && !removedIds.has(cable.from.module) && !removedIds.has(cable.to.module)) {
        ops.push({ op: "disconnect", from: cable.from, to: cable.to });
      }
    }
    for (const id of removedIds) ops.push({ op: "remove_module", id });
    for (const id of frames) ops.push({ op: "remove_frame", id });
    apply(ops);
  };

  return { onConnect, isValidConnection, onDelete };
}
