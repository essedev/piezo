import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { moduleSpec, type Patch } from "@engine/patch";
import type { LiveDocument } from "../../patch/lib/live-session";
import { ListenButton, type Listen } from "./listen-button";

interface Props {
  name: string;
  document: LiveDocument;
  patch: Patch;
  catalog: Catalog;
  listen: Listen;
  onResume: () => void;
}

const SHOWN_MODULES = 8;

/** The patch open right now, with its state, the way to hear it and the way back to it. */
export function ResumeCard({ name, document, patch, catalog, listen, onResume }: Props) {
  const labels = patch.modules.map((m) => moduleSpec(catalog, m.type)?.label ?? m.type);
  const state = document.dirty
    ? say("Unsaved changes", "Modifiche non salvate")
    : document.id
      ? say("Saved in My patches", "Salvata in Le mie patch")
      : say("Not saved", "Non salvata");
  return (
    <section
      aria-label={say("Open patch", "Patch aperta")}
      className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-block border border-line bg-panel px-5 py-4"
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
          {say("Open patch", "Patch aperta")}
        </p>
        <h2 className="truncate text-xl font-medium text-ink">{name}</h2>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-muted">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className={`size-1.5 rounded-full ${document.dirty ? "bg-accent" : "border border-ink-faint"}`}
            />
            {state}
          </span>
          <span>
            {patch.modules.length === 1
              ? say("1 module", "1 modulo")
              : say(`${patch.modules.length} modules`, `${patch.modules.length} moduli`)}
            ,{" "}
            {patch.cables.length === 1
              ? say("1 cable", "1 cavo")
              : say(`${patch.cables.length} cables`, `${patch.cables.length} cavi`)}
          </span>
        </p>
        {labels.length > 0 && (
          <p className="truncate font-mono text-[10.5px] tracking-[0.04em] text-ink-faint">
            {labels.slice(0, SHOWN_MODULES).join(" · ")}
            {labels.length > SHOWN_MODULES &&
              say(
                ` and ${labels.length - SHOWN_MODULES} more`,
                ` e altri ${labels.length - SHOWN_MODULES}`,
              )}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ListenButton {...listen} />
        <button
          type="button"
          onClick={onResume}
          autoFocus
          className="cursor-pointer rounded-block border border-accent bg-accent px-5 py-2 font-mono text-[12px] tracking-[0.08em] text-surface uppercase hover:bg-transparent hover:text-accent focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {say("Resume", "Riprendi")}
        </button>
      </div>
    </section>
  );
}
