import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { ModuleSpec, PortSpec } from "@engine/piezo_engine";
import { isSwitch } from "../lib/param-scale";
import { Knob } from "./knob";
import { SwitchControl } from "./switch-control";

export interface ModuleNodeData extends Record<string, unknown> {
  spec: ModuleSpec;
  params: Record<string, number>;
  onParam: (moduleId: string, paramId: string, value: number) => void;
  onStudy: (moduleId: string) => void;
  playing: boolean; // notes are held: lights the LED of live modules
}

export type ModuleNodeType = Node<ModuleNodeData, "module">;

const UNIT = 60; // px: one knob or one jack wide, like a hardware module's HP
const PADDING = 16;

// Controls per row: what the module asks for, otherwise up to four in one row.
function controlColumns(spec: ModuleSpec): number {
  if (spec.columns > 0) return spec.columns;
  return spec.params.length <= 4 ? spec.params.length : 3;
}

// Width in units: room for a row of controls and for every jack in one row.
function moduleUnits(spec: ModuleSpec): number {
  return Math.max(3, controlColumns(spec), spec.inputs.length + spec.outputs.length);
}

// A module drawn as a flat device: faceplate with screws, printed name, knobs, then the
// jack strip. Outputs sit on an inverted plate, as on hardware.
export function ModuleNode({ id, data, selected }: NodeProps<ModuleNodeType>) {
  const { spec, params, onParam, onStudy, playing } = data;
  // The id is printed only when it says more than the type (osc-2, melodia).
  const subtitle = id === spec.type ? spec.kind : `${spec.kind} · ${id}`;
  const units = moduleUnits(spec);
  const columns = Math.max(1, Math.min(units, controlColumns(spec)));
  return (
    <div
      style={{ width: units * UNIT + PADDING }}
      className={`device device-${spec.family} relative flex flex-col rounded-device border ${
        selected ? "border-accent" : "border-device-edge"
      }`}
    >
      <Screws />
      <header className="group/head flex items-start justify-between gap-2 px-3 pt-2.5 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-[10.5px] font-semibold tracking-[0.14em] text-device-ink uppercase">
              {spec.label}
            </h2>
            <Led behavior={spec.behavior} playing={playing} />
          </div>
          <p className="truncate font-mono text-[9px] text-device-print">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => onStudy(id)}
          aria-label={`Come funziona: ${spec.label}`}
          title="Come funziona"
          className="nodrag flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-device-edge font-mono text-[10px] text-device-print hover:border-accent hover:text-accent"
        >
          ?
        </button>
      </header>

      {spec.params.length > 0 && (
        <div
          className="nodrag nowheel grid justify-center gap-y-2 px-2 pb-3"
          style={{ gridTemplateColumns: `repeat(${columns}, ${UNIT}px)` }}
        >
          {spec.params.map((param) => {
            const Control = isSwitch(param) ? SwitchControl : Knob;
            return (
              <Control
                key={param.id}
                spec={param}
                value={params[param.id] ?? param.default}
                onChange={(value) => onParam(id, param.id, value)}
              />
            );
          })}
        </div>
      )}

      {spec.inputs.length + spec.outputs.length > 0 && (
        // One two-row grid for the whole strip (labels, then jacks), shared through subgrid:
        // every jack sits on the same line and the label row is only as tall as the longest
        // label, so the output plate keeps equal margins above and below.
        <div className="device-strip mt-auto grid grid-cols-[auto_auto] grid-rows-[auto_auto] justify-between gap-y-1 rounded-b-device border-t border-device-edge px-2 py-1.5">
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

// Active modules are always lit: they produce something on their own. Live ones light up
// while you play; passive ones have no light.
function Led({ behavior, playing }: { behavior: ModuleSpec["behavior"]; playing: boolean }) {
  if (behavior === "passive") return null;
  const on = behavior === "active" || playing;
  const title =
    behavior === "active" ? "Attivo: produce da solo" : "Dal vivo: si accende quando suoni";
  return <span title={title} className={`led size-1.5 rounded-full ${on ? "led-on" : ""}`} />;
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
