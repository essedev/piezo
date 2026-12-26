import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useState, type CSSProperties } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch, Position } from "@engine/patch";
import { useLocale } from "../../../lib/locale";
import type { Operation } from "../../patch/lib/operations";
import { useCanvasEdits } from "../hooks/use-canvas-edits";
import { useFlowElements } from "../hooks/use-flow-elements";
import { CableRopesContext, useReplug } from "../hooks/use-replug";
import { CableEdge, JACK_RADIUS } from "./cable-edge";
import { ConnectionLine } from "./connection-line";
import { isParamEnd } from "../lib/param-cables";
import { flowLabels } from "../lib/flow-labels";
import { frameIdOf } from "../lib/frames";
import { FrameNode } from "./frame-node";
import { ModuleNode } from "./module-node";
import { SignalLegend } from "./signal-legend";

const nodeTypes = { module: ModuleNode, frame: FrameNode };
const GRID = 16;
const edgeTypes = { cable: CableEdge };
// The minimap's size, set here and handed to the theme so the signal legend sits beside it.
const MINIMAP = { width: 200, height: 150 };
const MINIMAP_VARS = {
  "--minimap-width": `${MINIMAP.width}px`,
  "--minimap-height": `${MINIMAP.height}px`,
} as CSSProperties;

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
  // The minimap and the signal legend; off when the user hides them.
  overview?: boolean;
  // Cables silenced while the user isolates other parts of the patch, by key.
  silenced?: ReadonlySet<string>;
  // A double click on a sub-patch instance opens it.
  onEnter?: (moduleId: string) => void;
}

const NOTHING_SILENCED: ReadonlySet<string> = new Set();

export type CanvasTarget =
  | { kind: "pane"; flow: Position }
  | { kind: "selection"; ids: string[] }
  | { kind: "module"; id: string }
  | { kind: "frame"; id: string }
  | { kind: "cable"; key: string };

// The canvas is drawn from the patch: every change goes back as an operation.
export function PatchCanvas({
  patch,
  catalog,
  apply,
  onPaneDoubleClick,
  onContextMenu,
  onStudy,
  onModuleClick,
  playing = false,
  overview = true,
  silenced = NOTHING_SILENCED,
  onEnter,
}: Props) {
  const flow = useReactFlow();
  const locale = useLocale();
  // One object per language: React Flow takes a new one as a change.
  const labels = useMemo(() => flowLabels(locale), [locale]);
  const elements = useFlowElements({ patch, catalog, apply, onStudy, playing, silenced });
  const edits = useCanvasEdits(patch, catalog, apply);
  const replug = useReplug(apply, (end) => isParamEnd(patch, catalog, end));
  // While a cable is drawn or held, the parameters' jacks show where it can also go.
  const [connecting, setConnecting] = useState(false);
  const classes = [replug.holding && "cable-held", (connecting || replug.holding) && "connecting"];

  return (
    <CableRopesContext value={replug.ropes}>
      <ReactFlow
        {...elements}
        {...edits}
        {...replug.handlers}
        // The grip on an input plug covers the jack (see the theme for where it is drawn).
        reconnectRadius={JACK_RADIUS}
        className={classes.filter(Boolean).join(" ") || undefined}
        onConnectStart={() => setConnecting(true)}
        onConnectEnd={() => setConnecting(false)}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        style={MINIMAP_VARS}
        ariaLabelConfig={labels}
        proOptions={{ hideAttribution: true }}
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
          const frame = frameIdOf(node.id);
          // On one of several selected modules, the menu is the selection's.
          const selected = flow
            .getNodes()
            .filter((n) => n.selected && !frameIdOf(n.id))
            .map((n) => n.id);
          const target: CanvasTarget = frame
            ? { kind: "frame", id: frame }
            : node.selected && selected.length > 1
              ? { kind: "selection", ids: selected }
              : { kind: "module", id: node.id };
          onContextMenu?.(target, { x: event.clientX, y: event.clientY });
        }}
        onEdgeContextMenu={(event, edge) => {
          event.preventDefault();
          onContextMenu?.({ kind: "cable", key: edge.id }, { x: event.clientX, y: event.clientY });
        }}
        onSelectionContextMenu={(event, nodes) => {
          event.preventDefault();
          const ids = nodes.filter((n) => !frameIdOf(n.id)).map((n) => n.id);
          if (ids.length > 0) {
            onContextMenu?.({ kind: "selection", ids }, { x: event.clientX, y: event.clientY });
          }
        }}
        onNodeDoubleClick={(_event, node) => {
          if (patch.modules.find((m) => m.id === node.id)?.type.startsWith("sub:")) {
            onEnter?.(node.id);
          }
        }}
        onNodeClick={(_event, node) => !frameIdOf(node.id) && onModuleClick?.(node.id)}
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
        {overview && <MiniMap pannable zoomable nodeBorderRadius={2} style={MINIMAP} />}
        {overview && <SignalLegend />}
      </ReactFlow>
    </CableRopesContext>
  );
}
