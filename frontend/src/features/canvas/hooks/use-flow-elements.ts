import { useMemo, useRef, useState } from "react";
import type { EdgeChange, NodeChange, OnNodeDrag } from "@xyflow/react";
import type { Catalog } from "@engine/piezo_engine";
import {
  cableKey,
  cableSignal,
  moduleSpec,
  type Frame,
  type Patch,
  type Position,
} from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import type { CableEdgeType } from "../components/cable-edge";
import type { FrameNodeType } from "../components/frame-node";
import type { ModuleNodeType } from "../components/module-node";
import { frameIdOf, frameNodeId, modulesInside } from "../lib/frames";
import { modulation } from "../lib/param-cables";

const NO_MODULATION: Record<string, number> = {};

/** A node of the canvas: a module, or a frame behind the modules. */
export type CanvasNode = ModuleNodeType | FrameNodeType;

// A frame being dragged carries the modules inside it: where each one started.
type Carried = Record<string, { frame: string; start: Position; from: Position }>;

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
  // Cables the user silenced to isolate other parts, by key.
  silenced: ReadonlySet<string>;
}

// The React Flow nodes and edges, drawn from the patch. Only what is transient (a drag in
// progress, selection, measured sizes) is held here; a finished drag goes back as operations.
export function useFlowElements({ patch, catalog, apply, onStudy, playing, silenced }: Options) {
  const [dragging, setDragging] = useState<Record<string, Position>>({});
  const [measured, setMeasured] = useState<Record<string, Size>>({});
  const [selectedNodes, setSelectedNodes] = useState<ReadonlySet<string>>(new Set());
  const [selectedEdges, setSelectedEdges] = useState<ReadonlySet<string>>(new Set());
  // A frame's box while its edges are dragged, by node id; the patch gets it at the end.
  const [resizing, setResizing] = useState<Record<string, Partial<Frame>>>({});
  const carried = useRef<Carried>({});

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

  const onFrameChange = useMemo(
    () => (id: string, frame: Frame) => {
      apply([{ op: "set_frame", id, frame }]);
      setResizing((prev) => {
        const { [frameNodeId(id)]: _done, ...rest } = prev;
        return rest;
      });
    },
    [apply],
  );

  const frameNodes = useMemo<FrameNodeType[]>(
    () =>
      Object.entries(patch.layout.frames ?? {}).map(([frameId, frame]) => {
        const id = frameNodeId(frameId);
        const box = { ...frame, ...dragging[id], ...resizing[id] };
        return {
          id,
          type: "frame" as const,
          position: { x: box.x, y: box.y },
          width: box.width,
          height: box.height,
          // Its size is set, not found: without it React Flow measures it again every render.
          measured: { width: box.width, height: box.height },
          zIndex: -1,
          dragHandle: ".frame-title",
          data: { frameId, frame, onChange: onFrameChange },
          selected: selectedNodes.has(id),
        };
      }),
    [patch, dragging, resizing, selectedNodes, onFrameChange],
  );

  const moduleNodes = useMemo<ModuleNodeType[]>(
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

  // Frames first: drawn behind the modules.
  const nodes = useMemo<CanvasNode[]>(
    () => [...frameNodes, ...moduleNodes],
    [frameNodes, moduleNodes],
  );

  const edges = useMemo<CableEdgeType[]>(
    () =>
      patch.cables.map((c) => {
        const id = cableKey(c);
        return {
          id,
          type: "cable" as const,
          data: {
            signal: cableSignal(patch, catalog, c),
            silenced: silenced.has(id),
            amount: c.amount,
            onAmount,
          },
          source: c.from.module,
          sourceHandle: c.from.port,
          target: c.to.module,
          targetHandle: c.to.port,
          // Only the input end comes out by its plug: a cable always hangs from its output.
          reconnectable: "target" as const,
          selected: selectedEdges.has(id),
        };
      }),
    [patch, catalog, selectedEdges, onAmount, silenced],
  );

  const onNodesChange = (changes: NodeChange<CanvasNode>[]) => {
    const moved: Record<string, Position> = {};
    const sized: Record<string, Size> = {};
    const boxes: Record<string, Partial<Frame>> = {};
    let selection: Set<string> | null = null;
    // A frame's edge dragged from the left or the top moves it too: its position counts only
    // with a resize in the same batch, never as the last word of a drag.
    const resized = new Set(
      changes.flatMap((c) => (c.type === "dimensions" && c.resizing ? [c.id] : [])),
    );
    for (const change of changes) {
      const frame = "id" in change ? frameIdOf(change.id) : null;
      if (change.type === "position" && change.dragging && change.position) {
        moved[change.id] = change.position;
        // The modules a dragged frame carries move by as much as the frame did.
        for (const [module, c] of Object.entries(carried.current)) {
          if (c.frame !== change.id) continue;
          moved[module] = {
            x: c.from.x + change.position.x - c.start.x,
            y: c.from.y + change.position.y - c.start.y,
          };
        }
      } else if (frame && change.type === "position" && change.position && resized.has(change.id)) {
        boxes[change.id] = { ...boxes[change.id], ...change.position };
      } else if (frame && change.type === "dimensions" && change.dimensions && change.resizing) {
        boxes[change.id] = { ...boxes[change.id], ...change.dimensions };
      } else if (!frame && change.type === "dimensions" && change.dimensions) {
        sized[change.id] = change.dimensions;
      } else if (change.type === "select") {
        selection ??= new Set(selectedNodes);
        if (change.selected) selection.add(change.id);
        else selection.delete(change.id);
      }
    }
    if (Object.keys(moved).length > 0) setDragging((prev) => ({ ...prev, ...moved }));
    if (Object.keys(sized).length > 0) setMeasured((prev) => ({ ...prev, ...sized }));
    if (Object.keys(boxes).length > 0) {
      setResizing((prev) => {
        const next = { ...prev };
        for (const [id, box] of Object.entries(boxes)) next[id] = { ...prev[id], ...box };
        return next;
      });
    }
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

  // A frame takes along the modules inside it, unless they are dragged themselves.
  const onNodeDragStart: OnNodeDrag<CanvasNode> = (_event, _node, dragged) => {
    const draggedIds = new Set(dragged.map((n) => n.id));
    const next: Carried = {};
    for (const node of dragged) {
      const frameId = frameIdOf(node.id);
      const frame = frameId ? patch.layout.frames?.[frameId] : undefined;
      if (!frame) continue;
      for (const module of modulesInside(patch, frame)) {
        if (draggedIds.has(module) || next[module]) continue;
        next[module] = { frame: node.id, start: node.position, from: patch.layout.modules[module] };
      }
    }
    carried.current = next;
  };

  // One history entry for the whole drag, frames and what they carry included.
  const onNodeDragStop: OnNodeDrag<CanvasNode> = (_event, _node, dragged) => {
    const ops: Operation[] = dragged.map((n): Operation => {
      const frameId = frameIdOf(n.id);
      const frame = frameId ? patch.layout.frames?.[frameId] : undefined;
      if (frameId && frame) {
        return {
          op: "set_frame",
          id: frameId,
          frame: { ...frame, x: n.position.x, y: n.position.y },
        };
      }
      return { op: "move_module", id: n.id, position: n.position };
    });
    for (const module of Object.keys(carried.current)) {
      const position = dragging[module];
      if (position) ops.push({ op: "move_module", id: module, position });
    }
    carried.current = {};
    apply(ops);
    setDragging({});
  };

  return { nodes, edges, onNodesChange, onEdgesChange, onNodeDragStart, onNodeDragStop };
}
