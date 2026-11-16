import { useEffect, useRef } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Position } from "@engine/patch";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import {
  refreshSavedPatches,
  type SavedPatchesState,
  type SavedPatchSummary,
} from "../../patch/lib/saved-patches";
import { TEMPLATES, templatePatch, type Template } from "../../patch/lib/templates";
import { Menu } from "./menu";

interface Props {
  at: Position;
  catalog: Catalog;
  /** "Le mie patch", from the server. */
  library: SavedPatchesState;
  onPickTemplate: (template: Template) => void;
  onPickSaved: (saved: SavedPatchSummary) => void;
  onClose: () => void;
}

const DESCRIPTIONS: Record<SavedPatchSummary["origin"], string> = {
  user: "Copia salvata prima di caricare un modello.",
  llm: "Proposta dall'assistente.",
};

// The starting patches, each with what it teaches and how it is played, then the user's saved
// patches. Loading one is an ordinary edit: undo brings back the previous patch.
export function TemplatesMenu({
  at,
  catalog,
  library,
  onPickTemplate,
  onPickSaved,
  onClose,
}: Props) {
  const saved = library.list ?? [];
  // A list that failed to load is asked again when the menu opens, once.
  const retryOnOpen = useRef(library.list === null && !library.loading);
  useEffect(() => {
    if (retryOnOpen.current) void refreshSavedPatches();
  }, []);
  return (
    <Menu at={at} width={340} title="Modelli" label="Modelli" onClose={onClose}>
      <div className="max-h-[70vh] overflow-y-auto">
        {TEMPLATES.map((template, i) => (
          <Item
            key={template.id}
            autoFocus={i === 0}
            name={template.name}
            moves={movesOnItsOwn(templatePatch(template, catalog), catalog)}
            description={template.description}
            onClick={() => onPickTemplate(template)}
          />
        ))}
        {(saved.length > 0 || library.list === null) && (
          <p className="border-y border-line px-3 py-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
            Le mie patch
          </p>
        )}
        {library.list === null && (
          <p className="px-3 py-2.5 text-[12px] text-ink-muted">
            {library.loading ? "Carico le tue patch…" : library.error}
          </p>
        )}
        {saved.map((copy) => (
          <Item
            key={copy.id}
            name={copy.name}
            moves={movesOnItsOwn({ modules: copy.module_types.map((type) => ({ type })) }, catalog)}
            description={DESCRIPTIONS[copy.origin]}
            onClick={() => onPickSaved(copy)}
          />
        ))}
      </div>
    </Menu>
  );
}

function Item(props: {
  name: string;
  moves: boolean;
  description: string;
  autoFocus?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      autoFocus={props.autoFocus}
      onClick={props.onClick}
      className="flex w-full cursor-pointer flex-col gap-1 border-b border-line/60 px-3 py-2.5 text-left last:border-b-0 hover:bg-panel-head focus-visible:bg-panel-head focus-visible:outline-none"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-[11px] tracking-[0.06em] text-ink uppercase">
          {props.name}
        </span>
        <MovesTag moves={props.moves} />
      </span>
      <span className="text-[12px] leading-snug text-ink-muted">{props.description}</span>
    </button>
  );
}

// The one characteristic that matters when choosing a patch: does it play when you press start?
function MovesTag({ moves }: { moves: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center gap-1.5 font-mono text-[10px] ${
        moves ? "text-accent" : "text-ink-faint"
      }`}
    >
      <span
        className={`size-1.5 rounded-full ${moves ? "bg-accent" : "border border-ink-faint"}`}
        aria-hidden
      />
      {moves ? "suona da sola" : "da suonare"}
    </span>
  );
}
