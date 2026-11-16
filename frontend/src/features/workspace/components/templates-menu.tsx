import type { Position } from "@engine/patch";
import { TEMPLATES, type Template } from "../../patch/lib/templates";
import { Menu } from "./menu";

interface Props {
  at: Position;
  onPick: (template: Template) => void;
  onClose: () => void;
}

// The starting patches, each with what it teaches and how it is played. Loading one is an
// ordinary edit: undo brings back the patch you had.
export function TemplatesMenu({ at, onPick, onClose }: Props) {
  return (
    <Menu at={at} width={340} title="Modelli" label="Modelli" onClose={onClose}>
      {TEMPLATES.map((template, i) => (
        <button
          key={template.id}
          type="button"
          role="menuitem"
          autoFocus={i === 0}
          onClick={() => onPick(template)}
          className="flex w-full cursor-pointer flex-col gap-1 border-b border-line/60 px-3 py-2.5 text-left last:border-b-0 hover:bg-panel-head focus-visible:bg-panel-head focus-visible:outline-none"
        >
          <span className="flex items-baseline justify-between gap-3">
            <span className="font-mono text-[11px] tracking-[0.06em] text-ink uppercase">
              {template.name}
            </span>
            <span className="font-mono text-[10px] text-ink-faint">
              {template.plays === "self" ? "suona da solo" : "con la tastiera"}
            </span>
          </span>
          <span className="text-[12px] leading-snug text-ink-muted">{template.description}</span>
        </button>
      ))}
    </Menu>
  );
}
