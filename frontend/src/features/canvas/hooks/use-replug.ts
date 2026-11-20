import { createContext, useContext, useState } from "react";
import type { FinalConnectionState, HandleType } from "@xyflow/react";
import type { Cable, PortRef } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import type { CableEdgeType } from "../components/cable-edge";
import { CableRopes, replug } from "../lib/replug";

// The canvas's ropes, for the cables and for the one hanging from the pointer.
export const CableRopesContext = createContext<CableRopes | null>(null);

export function useCableRopes(): CableRopes {
  const ropes = useContext(CableRopesContext);
  if (!ropes) throw new Error("cables are drawn only inside the patch canvas");
  return ropes;
}

// Pulling a cable out of its input by the plug, through React Flow's reconnection: only the
// input end is offered (`reconnectable: "target"` on the edges), so the cable stays on its
// output and the line that follows the pointer starts there.
export function useReplug(apply: (ops: Operation[]) => void, isParam: (end: PortRef) => boolean) {
  const [ropes] = useState(() => new CableRopes());
  const [holding, setHolding] = useState(false);

  const onReconnectStart = (_event: unknown, edge: CableEdgeType) => {
    ropes.hold(edge.id);
    setHolding(true);
  };

  // React Flow offers reconnection only with an onReconnect; every drop is decided in
  // onReconnectEnd, which also sees drops on nothing and on the cable's own input.
  const onReconnect = () => {};

  const onReconnectEnd = (
    _event: unknown,
    edge: CableEdgeType,
    _type: HandleType,
    state: FinalConnectionState,
  ) => {
    setHolding(false);
    const { toHandle } = state;
    const over =
      toHandle?.type === "target" && toHandle.id
        ? { module: toHandle.nodeId, port: toHandle.id }
        : null;
    // The edge rather than the patch of the render the drag began in: a remote change may
    // have come since. A cable cut meanwhile is refused by apply, which says so.
    const cable = edgeCable(edge);
    const intoParam = over !== null && isParam(over);
    const { ops, plugged } = replug(cable, over, state.isValid === true, intoParam);
    ropes.land(plugged);
    if (ops.length > 0) apply(ops);
  };

  return { ropes, holding, handlers: { onReconnectStart, onReconnect, onReconnectEnd } };
}

function edgeCable(edge: CableEdgeType): Cable {
  const cable: Cable = {
    from: { module: edge.source, port: edge.sourceHandle ?? "" },
    to: { module: edge.target, port: edge.targetHandle ?? "" },
  };
  if (edge.data?.amount !== undefined) cable.amount = edge.data.amount;
  return cable;
}
