import type { ModuleSpec } from "@engine/piezo_engine";
import { BEHAVIORS, familyOf } from "../../catalog/lib/characteristics";
import { renderMarkdown } from "../lib/markdown";
import { moduleDoc } from "../lib/module-docs";

interface Props {
  moduleId: string;
  spec: ModuleSpec;
  onClose: () => void;
}

// The study page of the selected module, in a side panel that stays out of the way:
// it follows the selection while open and closes with Esc or the cross.
export function StudyPanel({ moduleId, spec, onClose }: Props) {
  const source = moduleDoc(spec.type);
  const page = source ? renderMarkdown(source) : null;
  return (
    <aside
      aria-label={`Come funziona: ${spec.label}`}
      className="panel-in flex w-80 shrink-0 flex-col border-l border-line bg-panel"
    >
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <p className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">Studio</p>
          <h2 className="mt-1 font-mono text-sm font-semibold tracking-[0.1em] text-ink uppercase">
            {page?.title ?? spec.label}
          </h2>
          <p className="font-mono text-[11px] text-ink-muted">
            {page?.kind ?? spec.kind} · {moduleId}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi"
          className="cursor-pointer rounded-block px-1.5 py-0.5 font-mono text-sm text-ink-muted hover:bg-panel-head hover:text-ink"
        >
          ×
        </button>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b border-line px-4 py-3 text-[12px] text-ink-muted">
        <dt className="text-ink-faint">Famiglia</dt>
        <dd>
          <span className="text-ink">{familyOf(spec).label}</span>, {familyOf(spec).description}
        </dd>
        <dt className="text-ink-faint">Comportamento</dt>
        <dd>
          <span className="text-ink">{BEHAVIORS[spec.behavior]?.label ?? spec.behavior}</span>,{" "}
          {BEHAVIORS[spec.behavior]?.description}
        </dd>
        <dt className="text-ink-faint">In inglese</dt>
        <dd>
          <span className="text-ink">{spec.jargon}</span>, il nome che trovi su manuali e altri
          synth
        </dd>
      </dl>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 text-[13px] text-ink-muted">
        {page ? page.body : <p>Per questo modulo non c'è ancora una scheda.</p>}
      </div>
    </aside>
  );
}
