import type { Catalog } from "@engine/piezo_engine";

interface Props {
  catalog: Catalog;
  onAdd: (type: string) => void;
}

// The catalog of the engine: a click drops the module in the middle of the view.
export function ModulePalette({ catalog, onAdd }: Props) {
  return (
    <nav className="flex w-44 shrink-0 flex-col gap-1 border-r border-panel-edge bg-panel p-3">
      <h2 className="mb-1 text-xs tracking-wider text-ink-muted uppercase">Moduli</h2>
      {catalog.modules.map((spec) => (
        <button
          key={spec.type}
          type="button"
          onClick={() => onAdd(spec.type)}
          className="cursor-pointer rounded-panel px-2 py-1.5 text-left text-sm text-ink hover:bg-panel-edge"
        >
          {spec.label}
        </button>
      ))}
    </nav>
  );
}
