import { useSyncExternalStore } from "react";
import type { Position } from "@engine/patch";
import {
  savedName,
  savedPatches,
  subscribeSavedPatches,
  type SavedPatch,
} from "../../patch/lib/saved-patches";
import { TEMPLATES, type Template } from "../../patch/lib/templates";
import { Menu } from "./menu";

interface Props {
  at: Position;
  onPickTemplate: (template: Template) => void;
  onPickSaved: (saved: SavedPatch) => void;
  onClose: () => void;
}

// The starting patches, each with what it teaches and how it is played, then the copies of
// the user's own patches. Loading one is an ordinary edit: undo brings back the previous patch.
export function TemplatesMenu({ at, onPickTemplate, onPickSaved, onClose }: Props) {
  const saved = useSyncExternalStore(subscribeSavedPatches, savedPatches);
  return (
    <Menu at={at} width={340} title="Modelli" label="Modelli" onClose={onClose}>
      <div className="max-h-[70vh] overflow-y-auto">
        {TEMPLATES.map((template, i) => (
          <Item
            key={template.id}
            autoFocus={i === 0}
            name={template.name}
            tag={template.plays === "self" ? "suona da solo" : "con la tastiera"}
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
                tag={`${copy.patch.modules.length} moduli`}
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
  tag: string;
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
        <span className="font-mono text-[10px] text-ink-faint">{props.tag}</span>
      </span>
      <span className="text-[12px] leading-snug text-ink-muted">{props.description}</span>
    </button>
  );
}
