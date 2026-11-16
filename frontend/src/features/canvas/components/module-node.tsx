import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { ModuleSpec, PortSpec } from "@engine/piezo_engine";
import { ParamSlider } from "./param-slider";

export interface ModuleNodeData extends Record<string, unknown> {
  spec: ModuleSpec;
  params: Record<string, number>;
  onParam: (moduleId: string, paramId: string, value: number) => void;
}

export type ModuleNodeType = Node<ModuleNodeData, "module">;

// A module as a block: a head with its name, the controls, then the jacks on the edges
// (inputs left, outputs right). Everything comes from the module definition.
export function ModuleNode({ id, data, selected }: NodeProps<ModuleNodeType>) {
  const { spec, params, onParam } = data;
  const jacks = spec.inputs.length + spec.outputs.length > 0;
  return (
    <div
      className={`w-56 overflow-visible rounded-block border bg-panel ${
        selected ? "border-accent" : "border-line"
      }`}
    >
      <header className="flex h-7 items-center justify-between gap-2 rounded-t-block border-b border-line bg-panel-head px-2.5">
        <h2 className="font-mono text-[11px] font-medium tracking-[0.08em] text-ink uppercase">
          {spec.label}
        </h2>
        <span className="font-mono text-[10px] text-ink-faint">{id}</span>
      </header>
      {spec.params.length > 0 && (
        <div className="nodrag nowheel flex flex-col gap-2 px-2.5 py-2.5">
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
      {jacks && (
        <div
          className={`grid grid-cols-2 py-1.5 ${spec.params.length > 0 ? "border-t border-line" : ""}`}
        >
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
      className={`relative px-2.5 py-[3px] font-mono text-[10px] tracking-[0.06em] text-ink-muted uppercase ${
        input ? "text-left" : "text-right"
      }`}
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
