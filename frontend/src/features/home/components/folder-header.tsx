import { say } from "@engine/locale";
import { OpenTag, RowAction } from "./patch-row";

interface Props {
  name: string;
  count: number;
  open: boolean;
  // The patch the live patch has open is inside: said on the header while it is closed.
  holdsOpen: boolean;
  dirty: boolean;
  onToggle: () => void;
  // Null for the patches out of every folder: no name to change, nothing to delete.
  onRename: (() => void) | null;
  onDelete: (() => void) | null;
}

/** The head of a group of "Le mie patch": opens and closes it, renames or deletes its folder. */
export function FolderHeader(props: Props) {
  return (
    <div className="group flex items-center gap-x-4 bg-panel-head/40 py-2 pr-4 pl-4 hover:bg-panel-head/70">
      <button
        type="button"
        onClick={props.onToggle}
        aria-expanded={props.open}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <svg
          aria-hidden
          viewBox="0 0 10 10"
          className={`size-2.5 shrink-0 text-ink-muted transition-transform ${props.open ? "rotate-90" : ""}`}
        >
          <path d="M3 1.5 7 5l-4 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span className="truncate text-[13px] text-ink">{props.name}</span>
        <span className="shrink-0 font-mono text-[10.5px] text-ink-faint">{props.count}</span>
        {!props.open && props.holdsOpen && <OpenTag dirty={props.dirty} />}
      </button>
      {(props.onRename || props.onDelete) && (
        <span className="flex items-center gap-0.5">
          {props.onRename && (
            <RowAction
              onClick={props.onRename}
              label={say(`Rename the folder ${props.name}`, `Rinomina la cartella ${props.name}`)}
            >
              {say("Rename", "Rinomina")}
            </RowAction>
          )}
          {props.onDelete && (
            <RowAction
              onClick={props.onDelete}
              label={say(`Delete the folder ${props.name}`, `Elimina la cartella ${props.name}`)}
              danger
            >
              {say("Delete", "Elimina")}
            </RowAction>
          )}
        </span>
      )}
    </div>
  );
}
