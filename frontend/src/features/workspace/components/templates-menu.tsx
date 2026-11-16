import { useSyncExternalStore } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Position } from "@engine/patch";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import {
  savedName,
  savedPatches,
  subscribeSavedPatches,
  type SavedPatch,
} from "../../patch/lib/saved-patches";
import { TEMPLATES, templatePatch, type Template } from "../../patch/lib/templates";
import { Menu } from "./menu";

interface Props {
  at: Position;
  catalog: Catalog;
  onPickTemplate: (template: Template) => void;
  onPickSaved: (saved: SavedPatch) => void;
  onClose: () => void;
}

// The starting patches, each with what it teaches and how it is played, then the copies of
// the user's own patches. Loading one is an ordinary edit: undo brings back the previous patch.
export function TemplatesMenu({ at, catalog, onPickTemplate, onPickSaved, onClose }: Props) {
  const saved = useSyncExternalStore(subscribeSavedPatches, savedPatches);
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
        {saved.length > 0 && (
          <>
            <p className="border-y border-line px-3 py-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
              Le mie patch
            </p>
            {saved.map((copy) => (
              <Item
                key={copy.id}
                name={savedName(copy)}
                moves={movesOnItsOwn(copy.patch, catalog)}
                description="Copia salvata prima di caricare un modello."
                onClick={() => onPickSaved(copy)}
              />
            ))}
          </>
        )}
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
  return moves ? (
    <span className="flex shrink-0 items-center gap-1.5 rounded-[2px] bg-accent px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.06em] text-surface uppercase">
      <span className="size-1.5 rounded-full bg-surface" aria-hidden />
      Si muove da solo
    </span>
  ) : (
    <span className="flex shrink-0 items-center gap-1.5 rounded-[2px] border border-line-strong px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.06em] text-ink-muted uppercase">
      <span className="size-1.5 rounded-full border border-ink-muted" aria-hidden />
      Aspetta te
    </span>
  );
}
