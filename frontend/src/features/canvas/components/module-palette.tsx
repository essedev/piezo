import type { Catalog } from "@engine/piezo_engine";
import { BehaviorChip, FamilyMark } from "../../catalog/components/module-tags";
import { FAMILIES } from "../../catalog/lib/characteristics";

interface Props {
  catalog: Catalog;
  onAdd: (type: string) => void;
}

// The catalog of the engine by family: a click drops the module in the middle of the view.
export function ModulePalette({ catalog, onAdd }: Props) {
  return (
    <nav className="flex w-48 shrink-0 flex-col overflow-y-auto border-r border-line bg-panel">
      {FAMILIES.map((family) => {
        const modules = catalog.modules.filter((m) => m.family === family.id);
        if (modules.length === 0) return null;
        return (
          <section key={family.id} aria-label={family.label}>
            <h2
              title={family.description}
              className={`family-${family.id} flex items-center gap-2 border-b border-line px-3 pt-3 pb-1.5 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase`}
            >
              <span className="family-square size-1.5" aria-hidden />
              {family.label}
            </h2>
            {modules.map((spec) => (
              <button
                key={spec.type}
                type="button"
                onClick={() => onAdd(spec.type)}
                title={spec.kind}
                className="group flex w-full cursor-pointer items-center justify-between gap-2 border-b border-line/60 px-3 py-2 text-left font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
              >
                <span className="flex items-center gap-2">
                  <FamilyMark spec={spec} />
                  {spec.label}
                </span>
                <BehaviorChip spec={spec} />
              </button>
            ))}
          </section>
        );
      })}
    </nav>
  );
}
