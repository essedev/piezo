import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { ModuleSpec, PortSpec } from "@engine/piezo_engine";
import { Knob } from "./knob";

export interface ModuleNodeData extends Record<string, unknown> {
  spec: ModuleSpec;
  params: Record<string, number>;
  onParam: (moduleId: string, paramId: string, value: number) => void;
}

export type ModuleNodeType = Node<ModuleNodeData, "module">;

const UNIT = 60; // px: one knob or one jack wide, like a hardware module's HP
const PADDING = 16;

// Width in units: room for the knobs (up to four in a row) and for every jack in one row.
function moduleUnits(spec: ModuleSpec): number {
  const params = spec.params.length;
  const knobColumns = params <= 4 ? params : 3;
  return Math.max(2, knobColumns, spec.inputs.length + spec.outputs.length);
}

// A module drawn as a flat device: faceplate with screws, printed name, knobs, then the
// jack strip. Outputs sit on an inverted plate, as on hardware.
export function ModuleNode({ id, data, selected }: NodeProps<ModuleNodeType>) {
  const { spec, params, onParam } = data;
  const units = moduleUnits(spec);
  const columns = Math.min(units, spec.params.length <= 4 ? Math.max(spec.params.length, 1) : 3);
  return (
    <div
      style={{ width: units * UNIT + PADDING }}
      className={`device relative flex flex-col rounded-device border bg-device ${
        selected ? "border-accent" : "border-device-edge"
      }`}
    >
      <Screws />
      <header className="flex items-baseline justify-between gap-2 px-3 pt-2.5 pb-2">
        <h2 className="font-mono text-[10.5px] font-semibold tracking-[0.14em] text-device-ink uppercase">
          {spec.label}
        </h2>
        <span className="font-mono text-[9px] text-device-print">{id}</span>
      </header>

      {spec.params.length > 0 && (
        <div
          className="nodrag nowheel grid justify-center gap-y-2 px-2 pb-3"
          style={{ gridTemplateColumns: `repeat(${columns}, ${UNIT}px)` }}
        >
          {spec.params.map((param) => (
            <Knob
              key={param.id}
              spec={param}
              value={params[param.id] ?? param.default}
              onChange={(value) => onParam(id, param.id, value)}
            />
          ))}
        </div>
      )}

      {spec.inputs.length + spec.outputs.length > 0 && (
        // One two-row grid for the whole strip (labels, then jacks), shared through subgrid:
        // every jack sits on the same line and the label row is only as tall as the longest
        // label, so the output plate keeps equal margins above and below.
        <div className="mt-auto grid grid-cols-[auto_auto] grid-rows-[auto_auto] justify-between gap-y-1 rounded-b-device border-t border-device-edge bg-device-strip px-2 py-1.5">
          <div className="row-span-2 grid auto-cols-[60px] grid-flow-col grid-rows-subgrid py-1.5">
            {spec.inputs.map((port) => (
              <Jack key={port.id} port={port} side="input" />
            ))}
          </div>
          {spec.outputs.length > 0 && (
            <div className="col-start-2 row-span-2 grid auto-cols-[60px] grid-flow-col grid-rows-subgrid rounded-[3px] bg-device-plate py-1.5">
              {spec.outputs.map((port) => (
                <Jack key={port.id} port={port} side="output" />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Jack({ port, side }: { port: PortSpec; side: "input" | "output" }) {
  const output = side === "output";
  return (
    <div className="row-span-2 grid grid-rows-subgrid justify-items-center">
      <span
        className={`self-center px-1 text-center font-mono text-[8px] leading-[9px] tracking-[0.06em] uppercase ${
          output ? "text-device-plate-ink" : "text-device-print"
        }`}
      >
        {port.label}
      </span>
      <Handle
        type={output ? "source" : "target"}
        position={Position.Bottom}
        id={port.id}
        className="jack"
      />
    </div>
  );
}

function Screws() {
  return (
    <>
      {["top-1 left-1", "top-1 right-1", "bottom-1 left-1", "bottom-1 right-1"].map((at) => (
        <span key={at} className={`screw absolute ${at}`} aria-hidden />
      ))}
    </>
  );
}
