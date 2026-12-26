import { read } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { BEHAVIORS, FAMILIES } from "../../catalog/lib/characteristics";

interface Props {
  catalog: Catalog;
  onAdd: (type: string) => void;
}

// The catalog of the engine by family: a click drops the module in the middle of the view.
// What a module is and how it behaves shows on hover, to keep the list quiet.
export function ModulePalette({ catalog, onAdd }: Props) {
  return (
    <nav className="flex w-44 shrink-0 flex-col overflow-y-auto border-r border-line bg-panel">
      {FAMILIES.map((family) => {
        const modules = catalog.modules.filter((m) => m.family === family.id);
        if (modules.length === 0) return null;
        return (
          <section key={family.id} aria-label={read(family.label)}>
            <h2
              title={read(family.description)}
              className="border-b border-line px-3 pt-3 pb-1.5 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase"
            >
              {read(family.label)}
            </h2>
            {modules.map((spec) => (
              <button
                key={spec.type}
                type="button"
                onClick={() => onAdd(spec.type)}
                title={`${spec.kind}, ${read(BEHAVIORS[spec.behavior].label)}`}
                className="group flex w-full cursor-pointer items-center justify-between border-b border-line/60 px-3 py-2 text-left font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
              >
                {spec.label}
                <span className="text-ink-faint group-hover:text-accent">+</span>
              </button>
            ))}
          </section>
        );
      })}
    </nav>
  );
}
