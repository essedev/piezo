import { useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type IsValidConnection,
  type NodeChange,
  type OnDelete,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, moduleSpec, type Patch, type Position } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import { CableEdge, type CableEdgeType } from "./cable-edge";
import { ConnectionLine } from "./connection-line";
import { ModuleNode, type ModuleNodeType } from "./module-node";

const nodeTypes = { module: ModuleNode };
const GRID = 16;
const edgeTypes = { cable: CableEdge };

interface Props {
  patch: Patch;
  catalog: Catalog;
  apply: (ops: Operation[], coalesceKey?: string) => void;
  // Double click on the empty canvas, with the screen point and the canvas point.
  onPaneDoubleClick?: (screen: Position, flow: Position) => void;
  // Right click: the page owns the menu, the browser's never shows on the canvas.
  onContextMenu?: (target: CanvasTarget, screen: Position) => void;
  onStudy: (moduleId: string) => void;
  playing?: boolean; // notes held right now
  // A module clicked: the study panel follows the selection while open.
  onModuleClick?: (moduleId: string) => void;
}

export type CanvasTarget =
  | { kind: "pane"; flow: Position }
  | { kind: "module"; id: string }
  | { kind: "cable"; key: string };

// The canvas is drawn from the patch: every change goes back as an operation. Only what is
// transient (a drag in progress, selection, measured sizes) is held here.
export function PatchCanvas({
  patch,
  catalog,
  apply,
  onPaneDoubleClick,
  onContextMenu,
  onStudy,
  onModuleClick,
  playing = false,
}: Props) {
  const flow = useReactFlow();
  const [dragging, setDragging] = useState<Record<string, Position>>({});
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const [selectedNodes, setSelectedNodes] = useState<ReadonlySet<string>>(new Set());
  const [selectedEdges, setSelectedEdges] = useState<ReadonlySet<string>>(new Set());

  const onParam = useMemo(
    () => (module: string, param: string, value: number) =>
      apply([{ op: "set_param", module, param, value }], `param:${module}.${param}`),
    [apply],
  );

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
            data: { spec, params: m.params, onParam, onStudy, playing },
            selected: selectedNodes.has(m.id),
            measured: measured[m.id],
          },
        ];
      }),
    [patch, catalog, dragging, measured, selectedNodes, onParam, onStudy, playing],
  );

  const edges = useMemo<CableEdgeType[]>(
    () =>
      patch.cables.map((c) => {
        const id = cableKey(c);
        return {
          id,
          type: "cable" as const,
          data: { color: patch.layout.cables[id] ?? 0 },
          source: c.from.module,
          sourceHandle: c.from.port,
          target: c.to.module,
          targetHandle: c.to.port,
          selected: selectedEdges.has(id),
        };
      }),
    [patch, selectedEdges],
  );

  const onNodesChange = (changes: NodeChange<ModuleNodeType>[]) => {
    const moved: Record<string, Position> = {};
    const sized: Record<string, { width: number; height: number }> = {};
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

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeDragStop={onNodeDragStop}
      onConnect={onConnect}
      isValidConnection={isValidConnection}
      onDelete={onDelete}
      onPaneClick={(event) => {
        if (event.detail !== 2 || !onPaneDoubleClick) return;
        const screen = { x: event.clientX, y: event.clientY };
        onPaneDoubleClick(screen, flow.screenToFlowPosition(screen));
      }}
      zoomOnDoubleClick={false}
      onPaneContextMenu={(event) => {
        event.preventDefault();
        const screen = { x: event.clientX, y: event.clientY };
        onContextMenu?.({ kind: "pane", flow: flow.screenToFlowPosition(screen) }, screen);
      }}
      onNodeContextMenu={(event, node) => {
        event.preventDefault();
        onContextMenu?.({ kind: "module", id: node.id }, { x: event.clientX, y: event.clientY });
      }}
      onEdgeContextMenu={(event, edge) => {
        event.preventDefault();
        onContextMenu?.({ kind: "cable", key: edge.id }, { x: event.clientX, y: event.clientY });
      }}
      onSelectionContextMenu={(event) => event.preventDefault()}
      onNodeClick={(_event, node) => onModuleClick?.(node.id)}
      connectionLineComponent={ConnectionLine}
      connectionMode={ConnectionMode.Strict}
      deleteKeyCode={["Backspace", "Delete"]}
      colorMode="dark"
      snapToGrid
      snapGrid={[GRID, GRID]}
      minZoom={0.2}
      maxZoom={2}
      fitView
    >
      <Background variant={BackgroundVariant.Lines} gap={GRID} lineWidth={1} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeBorderRadius={2} />
    </ReactFlow>
  );
}
