import type { ModuleSpec } from "@engine/piezo_engine";
import { BEHAVIORS, familyOf } from "../lib/characteristics";

// The family as a colored square with its name, and the behavior as a small outlined chip.
export function FamilyMark({ spec, withLabel = false }: { spec: ModuleSpec; withLabel?: boolean }) {
  const family = familyOf(spec);
  return (
    <span className={`family-${family.id} inline-flex items-center gap-1.5`} title={family.label}>
      <span className="family-square size-2 shrink-0" aria-hidden />
      {withLabel && <span>{family.label}</span>}
    </span>
  );
}

export function BehaviorChip({ spec }: { spec: ModuleSpec }) {
  const behavior = BEHAVIORS[spec.behavior];
  return (
    <span
      title={behavior?.description}
      className={`behavior-${spec.behavior} shrink-0 rounded-[2px] border px-1 py-px font-mono text-[8.5px] leading-none tracking-[0.08em] whitespace-nowrap uppercase`}
    >
      {behavior?.label ?? spec.behavior}
    </span>
  );
}
