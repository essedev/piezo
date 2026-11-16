import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { ModuleSpec, PortSpec } from "@engine/piezo_engine";
import { ParamSlider } from "./param-slider";

export interface ModuleNodeData extends Record<string, unknown> {
  spec: ModuleSpec;
  params: Record<string, number>;
  onParam: (moduleId: string, paramId: string, value: number) => void;
}

export type ModuleNodeType = Node<ModuleNodeData, "module">;

// A module drawn from its definition: header, one control per parameter, then the jacks.
// Inputs sit on the left edge, outputs on the right, each next to its label.
export function ModuleNode({ id, data, selected }: NodeProps<ModuleNodeType>) {
  const { spec, params, onParam } = data;
  const rows = Math.max(spec.inputs.length, spec.outputs.length);
  return (
    <div
      className={`w-60 rounded-panel border bg-panel shadow-lg shadow-black/40 ${
        selected ? "border-brass" : "border-panel-edge"
      }`}
    >
      <header className="flex items-baseline justify-between gap-2 border-b border-panel-edge px-3 py-2">
        <h2 className="font-display text-lg text-brass">{spec.label}</h2>
        <span className="font-mono text-xs text-ink-muted">{id}</span>
      </header>
      {spec.params.length > 0 && (
        <div className="nodrag nowheel flex flex-col gap-3 px-3 py-3">
          {spec.params.map((param) => (
            <ParamSlider
              key={param.id}
              spec={param}
              value={params[param.id] ?? param.default}
              onChange={(value) => onParam(id, param.id, value)}
            />
          ))}
        </div>
      )}
      {rows > 0 && (
        <div className="grid grid-cols-2 border-t border-panel-edge py-1 text-xs">
          <div>
            {spec.inputs.map((port) => (
              <Jack key={port.id} port={port} side="input" />
            ))}
          </div>
          <div>
            {spec.outputs.map((port) => (
              <Jack key={port.id} port={port} side="output" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Jack({ port, side }: { port: PortSpec; side: "input" | "output" }) {
  const input = side === "input";
  return (
    <div
      className={`relative px-3 py-1 ${input ? "text-left text-ink-muted" : "text-right text-signal"}`}
    >
      {port.label}
      <Handle
        type={input ? "target" : "source"}
        position={input ? Position.Left : Position.Right}
        id={port.id}
        className="jack"
      />
    </div>
  );
}
