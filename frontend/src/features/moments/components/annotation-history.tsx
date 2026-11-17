import { errorMessage } from "../../../lib/api-client";
import { formatModified } from "../../home/lib/dates";
import { useMomentMutations } from "../hooks/use-moments";
import type { Annotation } from "../lib/api";
import { judgmentSummary } from "../lib/judgment";

const signed = new Intl.NumberFormat("it-IT", {
  signDisplay: "exceptZero",
  maximumFractionDigits: 2,
});

/** The judgments given so far, newest first, each with the way to take it back. */
export function AnnotationHistory({
  momentId,
  annotations,
  shownRender,
}: {
  momentId: string;
  annotations: Annotation[];
  // The render on the page: a judgment of another one says so.
  shownRender: string | null;
}) {
  const { unannotate } = useMomentMutations();
  if (annotations.length === 0) {
    return <p className="text-[12.5px] text-ink-faint">Nessun giudizio, per ora.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {unannotate.isError && (
        <p role="alert" className="text-[12px] text-danger">
          Giudizio non eliminato: {errorMessage(unannotate.error)}.
        </p>
      )}
      <ul aria-label="Giudizi" className="divide-y divide-line/60">
        {annotations.map((a) => (
          <li key={a.id} className="group flex items-start gap-3 py-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[13px] text-ink">{judgmentSummary(a) || "—"}</span>
              {a.note && judgmentSummary(a) !== a.note && (
                <span className="text-[12.5px] whitespace-pre-line text-ink-muted">{a.note}</span>
              )}
              <span className="flex gap-3 font-mono text-[10.5px] text-ink-faint">
                <span>{formatModified(a.created_at)}</span>
                {a.valence !== null && <span>valenza {signed.format(a.valence)}</span>}
                {a.arousal !== null && <span>attivazione {signed.format(a.arousal)}</span>}
                {a.render_id !== shownRender && <span>su un render precedente</span>}
              </span>
            </div>
            <button
              type="button"
              aria-label="Elimina questo giudizio"
              disabled={unannotate.isPending}
              onClick={() => unannotate.mutate({ id: momentId, annotationId: a.id })}
              className="cursor-pointer rounded-block px-2 py-1 font-mono text-[10.5px] tracking-[0.06em] text-ink-faint uppercase hover:bg-panel-head hover:text-danger group-hover:text-ink-muted"
            >
              Elimina
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
