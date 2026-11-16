import type { Catalog } from "@engine/piezo_engine";

interface Props {
  catalog: Catalog;
  onAdd: (type: string) => void;
}

// The catalog of the engine: a click drops the module in the middle of the view.
export function ModulePalette({ catalog, onAdd }: Props) {
  return (
    <nav className="flex w-44 shrink-0 flex-col border-r border-line bg-panel">
      <h2 className="border-b border-line px-3 py-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
        Moduli
      </h2>
      {catalog.modules.map((spec) => (
        <button
          key={spec.type}
          type="button"
          onClick={() => onAdd(spec.type)}
          className="group flex cursor-pointer items-center justify-between border-b border-line/60 px-3 py-2 text-left font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
        >
          {spec.label}
          <span className="text-ink-faint group-hover:text-accent">+</span>
        </button>
      ))}
    </nav>
  );
}
