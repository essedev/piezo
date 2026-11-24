import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import type { Features } from "../hooks/use-features";
import { FEATURES } from "../lib/features";

/** The optional features with a switch each; a feature turned off leaves menus and bars. */
export function FeaturesDialog({ features, onClose }: { features: Features; onClose: () => void }) {
  return (
    <Dialog title="Funzioni" onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        Spegni quello che non usi: sparisce da menu e barre. La scelta vale per il tuo account, su
        ogni browser.
      </p>
      <ul className="flex flex-col divide-y divide-line">
        {FEATURES.map((feature) => {
          const on = features.on(feature.id);
          return (
            <li key={feature.id} className="flex items-start gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-ink">{feature.label}</p>
                <p className="text-[12px] leading-snug text-ink-muted">{feature.description}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={feature.label}
                onClick={() => features.set(feature.id, !on)}
                className={`mt-0.5 flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-colors focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  on ? "border-accent bg-accent" : "border-line-strong bg-panel-head"
                }`}
              >
                <span
                  className={`size-3.5 rounded-full transition-transform ${
                    on ? "translate-x-4 bg-panel" : "bg-ink-muted"
                  }`}
                />
              </button>
            </li>
          );
        })}
      </ul>
      {features.error && (
        <p className="text-[12px] text-danger">
          Scelta non salvata: {errorMessage(features.error)}.
        </p>
      )}
      <DialogButtons>
        <DialogButton tone="main" onClick={onClose}>
          Fatto
        </DialogButton>
      </DialogButtons>
    </Dialog>
  );
}
