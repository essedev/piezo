import { useMemo, useState } from "react";
import type { EdgeChange, NodeChange, OnNodeDrag } from "@xyflow/react";
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, cableSignal, moduleSpec, type Patch, type Position } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import type { CableEdgeType } from "../components/cable-edge";
import type { ModuleNodeType } from "../components/module-node";
import { modulation } from "../lib/param-cables";

const NO_MODULATION: Record<string, number> = {};

interface Size {
  width: number;
  height: number;
}

interface Options {
  patch: Patch;
  catalog: Catalog;
  apply: (ops: Operation[], coalesceKey?: string) => void;
  onStudy: (moduleId: string) => void;
  playing: boolean;
}

// The React Flow nodes and edges, drawn from the patch. Only what is transient (a drag in
// progress, selection, measured sizes) is held here; a finished drag goes back as operations.
export function useFlowElements({ patch, catalog, apply, onStudy, playing }: Options) {
  const [dragging, setDragging] = useState<Record<string, Position>>({});
  const [measured, setMeasured] = useState<Record<string, Size>>({});
  const [selectedNodes, setSelectedNodes] = useState<ReadonlySet<string>>(new Set());
  const [selectedEdges, setSelectedEdges] = useState<ReadonlySet<string>>(new Set());

  const onParam = useMemo(
    () => (module: string, param: string, value: number) =>
      apply([{ op: "set_param", module, param, value }], `param:${module}.${param}`),
    [apply],
  );

  // One history entry for a whole drag of a cable's depth, as for a knob.
  const onAmount = useMemo(
    () => (key: string, amount: number) => {
      const cable = patch.cables.find((c) => cableKey(c) === key);
      if (!cable) return;
      apply([{ op: "set_amount", from: cable.from, to: cable.to, amount }], `amount:${key}`);
    },
    [apply, patch],
  );

  const moved = useMemo(() => modulation(patch), [patch]);

  const nodes = useMemo<ModuleNodeType[]>(
    () =>
      patch.modules.flatMap((m) => {
        const spec = moduleSpec(catalog, m.type);
        if (!spec) return [];
        return [
          {
            id: m.id,
            type: "module" as const,
            position: dragging[m.id] ?? patch.layout.modules[m.id] ?? { x: 0, y: 0 },
            data: {
              spec,
              params: m.params,
              modulation: moved.get(m.id) ?? NO_MODULATION,
              onParam,
              onStudy,
              playing,
            },
            selected: selectedNodes.has(m.id),
            measured: measured[m.id],
          },
        ];
      }),
    [patch, catalog, dragging, measured, selectedNodes, moved, onParam, onStudy, playing],
  );

  const edges = useMemo<CableEdgeType[]>(
    () =>
      patch.cables.map((c) => {
        const id = cableKey(c);
        return {
          id,
          type: "cable" as const,
          data: { signal: cableSignal(patch, catalog, c), amount: c.amount, onAmount },
          source: c.from.module,
          sourceHandle: c.from.port,
          target: c.to.module,
          targetHandle: c.to.port,
          // Only the input end comes out by its plug: a cable always hangs from its output.
          reconnectable: "target" as const,
          selected: selectedEdges.has(id),
        };
      }),
    [patch, catalog, selectedEdges, onAmount],
  );

  const onNodesChange = (changes: NodeChange<ModuleNodeType>[]) => {
    const moved: Record<string, Position> = {};
    const sized: Record<string, Size> = {};
    let selection: Set<string> | null = null;
    for (const change of changes) {
      if (change.type === "position" && change.dragging && change.position) {
        moved[change.id] = change.position;
      } else if (change.type === "dimensions" && change.dimensions) {
        sized[change.id] = change.dimensions;
      } else if (change.type === "select") {
        selection ??= new Set(selectedNodes);
        if (change.selected) selection.add(change.id);
        else selection.delete(change.id);
      }
    }
    if (Object.keys(moved).length > 0) setDragging((prev) => ({ ...prev, ...moved }));
    if (Object.keys(sized).length > 0) setMeasured((prev) => ({ ...prev, ...sized }));
    if (selection) setSelectedNodes(selection);
  };

  const onEdgesChange = (changes: EdgeChange<CableEdgeType>[]) => {
    let selection: Set<string> | null = null;
    for (const change of changes) {
      if (change.type !== "select") continue;
      selection ??= new Set(selectedEdges);
      if (change.selected) selection.add(change.id);
      else selection.delete(change.id);
    }
    if (selection) setSelectedEdges(selection);
  };

  // One history entry for the whole drag, even with several modules selected.
  const onNodeDragStop: OnNodeDrag<ModuleNodeType> = (_event, _node, dragged) => {
    apply(dragged.map((n) => ({ op: "move_module", id: n.id, position: n.position })));
    setDragging({});
  };

  return { nodes, edges, onNodesChange, onEdgesChange, onNodeDragStop };
}
