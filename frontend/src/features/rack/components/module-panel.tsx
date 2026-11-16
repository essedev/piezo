import type { ModuleSpec } from "@engine/piezo_engine";
import { ParamSlider } from "./param-slider";

interface Props {
  id: string;
  spec: ModuleSpec;
  values: Record<string, number>;
  onChange: (paramId: string, value: number) => void;
}

// A module drawn from its definition: name, ports and one control per parameter.
export function ModulePanel({ id, spec, values, onChange }: Props) {
  return (
    <section className="flex min-w-52 flex-1 flex-col gap-4 rounded-panel border border-panel-edge bg-panel p-4">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg text-brass">{spec.label}</h2>
        <span className="font-mono text-xs text-ink-muted">{id}</span>
      </header>
      {spec.params.length === 0 ? (
        <p className="text-sm text-ink-muted">Nessun controllo.</p>
      ) : (
        spec.params.map((param) => (
          <ParamSlider
            key={param.id}
            spec={param}
            value={values[param.id] ?? param.default}
            onChange={(value) => onChange(param.id, value)}
          />
        ))
      )}
      <footer className="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">
        {spec.inputs.map((port) => (
          <span key={`in-${port.id}`}>◂ {port.label}</span>
        ))}
        {spec.outputs.map((port) => (
          <span key={`out-${port.id}`} className="text-signal">
            {port.label} ▸
          </span>
        ))}
      </footer>
    </section>
  );
}
