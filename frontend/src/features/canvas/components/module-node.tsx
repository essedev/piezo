import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { read, say } from "@engine/locale";
import type { ModuleSpec, ParamSpec, PortSpec } from "@engine/piezo_engine";
import { useLocale } from "../../../lib/locale";
import { SIGNALS } from "../../catalog/lib/characteristics";
import { isSwitch } from "../lib/param-scale";
import { Knob } from "./knob";
import { ModuleDisplay } from "./module-display";
import { SwitchControl } from "./switch-control";

export interface ModuleNodeData extends Record<string, unknown> {
  spec: ModuleSpec;
  params: Record<string, number>;
  // How far the cables into each parameter move it, summed; absent when none does.
  modulation: Record<string, number>;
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

// A module that shows a signal is wide enough to read it.
const DISPLAY_UNITS = 5;

// Width in units: room for a row of controls and for every jack in one row.
function moduleUnits(spec: ModuleSpec): number {
  const least = spec.display ? DISPLAY_UNITS : 3;
  return Math.max(least, controlColumns(spec), spec.inputs.length + spec.outputs.length);
}

// A module drawn as a flat device: faceplate with screws, printed name, knobs, then the
// jack strip. Outputs sit on an inverted plate, as on hardware.
export function ModuleNode({ id, data, selected }: NodeProps<ModuleNodeType>) {
  // React Flow renders a node again only when its data changes, not with the page.
  useLocale();
  const { spec, params, modulation, onParam, onStudy, playing } = data;
  const units = moduleUnits(spec);
  const columns = Math.max(1, Math.min(units, controlColumns(spec)));
  return (
    <div
      style={{ width: units * UNIT + PADDING }}
      className={`device device-${spec.family} relative flex flex-col rounded-device border ${
        selected ? "border-accent" : "device-border"
      }`}
    >
      <Screws />
      <header className="px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-2">
          <h2 className="device-name font-mono text-[10.5px] font-semibold tracking-[0.14em] uppercase">
            {spec.label}
          </h2>
          <Led behavior={spec.behavior} playing={playing} />
        </div>
        <p className="flex flex-wrap gap-x-1 font-mono text-[9px] text-device-print">
          <StudyLink label={spec.label} kind={spec.kind} onOpen={() => onStudy(id)} />
          <span className="whitespace-nowrap">· {id}</span>
        </p>
      </header>

      {spec.display && <ModuleDisplay moduleId={id} spec={spec} />}

      {spec.params.length > 0 && (
        <div
          className="nodrag nowheel grid justify-center gap-y-2 px-2 pb-3"
          style={{ gridTemplateColumns: `repeat(${columns}, ${UNIT}px)` }}
        >
          {spec.params.map((param) => (
            <div key={param.id} className="param-slot relative">
              {isSwitch(param) ? (
                <SwitchControl
                  spec={param}
                  value={params[param.id] ?? param.default}
                  onChange={(value) => onParam(id, param.id, value)}
                />
              ) : (
                <Knob
                  spec={param}
                  value={params[param.id] ?? param.default}
                  modulation={modulation[param.id]}
                  onChange={(value) => onParam(id, param.id, value)}
                />
              )}
              <ParamJack param={param} connected={param.id in modulation} />
            </div>
          ))}
        </div>
      )}

      {spec.inputs.length + spec.outputs.length > 0 && (
        // One two-row grid for the whole strip (labels, then jacks), shared through subgrid:
        // every jack sits on the same line and the label row is only as tall as the longest
        // label, so the output plate keeps equal margins above and below.
        <div className="device-strip mt-auto grid grid-cols-[auto_auto] grid-rows-[auto_auto] justify-between gap-y-1 rounded-b-device border-t px-2 py-1.5">
          <div className="row-span-2 grid auto-cols-[60px] grid-flow-col grid-rows-subgrid py-1.5">
            {spec.inputs.map((port) => (
              <Jack key={port.id} port={port} side="input" />
            ))}
          </div>
          {spec.outputs.length > 0 && (
            <div className="plate col-start-2 row-span-2 grid auto-cols-[60px] grid-flow-col grid-rows-subgrid rounded-[3px] bg-device-plate py-1.5">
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

// The kind is the way into the module's Studio page, which explains exactly that kind. A real
// button, kept out of the node's drag; Enter and Space stay with the button instead of also
// selecting the node.
function StudyLink({ label, kind, onOpen }: { label: string; kind: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
      aria-label={say(`Open the ${label} page in Studio`, `Apri la scheda di ${label} in Studio`)}
      title={say("Open its page in Studio", "Apri la scheda in Studio")}
      className="nodrag device-kind"
    >
      {kind}
    </button>
  );
}

function Jack({ port, side }: { port: PortSpec; side: "input" | "output" }) {
  const output = side === "output";
  const signal = SIGNALS.find((s) => s.id === port.signal);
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
        title={`${port.label}: ${signal ? read(signal.label) : port.signal}`}
        className={`jack signal-${port.signal}`}
      />
    </div>
  );
}

// Every parameter is also an input (patch v3): a small jack beside its control, which stays
// out of sight until a cable reaches it or could, and never starts a cable itself.
function ParamJack({ param, connected }: { param: ParamSpec; connected: boolean }) {
  return (
    <Handle
      type="target"
      position={Position.Bottom}
      id={param.id}
      isConnectableStart={false}
      title={say(`${param.label}: modulate with a cable`, `${param.label}: modula con un cavo`)}
      className={`jack param-jack signal-control ${connected ? "param-jack-on" : ""}`}
    />
  );
}

// Active modules are always lit: they produce something on their own. Live ones light up
// while you play; passive ones have no light.
function Led({ behavior, playing }: { behavior: ModuleSpec["behavior"]; playing: boolean }) {
  if (behavior === "passive") return null;
  const on = behavior === "active" || playing;
  const title =
    behavior === "active"
      ? say("Active: it plays on its own", "Attivo: produce da solo")
      : say("Live: it wakes up when you play", "Dal vivo: si accende quando suoni");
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
