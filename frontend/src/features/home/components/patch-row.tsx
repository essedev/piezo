import { say } from "@engine/locale";
import type { Position } from "@engine/patch";
import { MovesTag } from "../../documents/components/moves-tag";
import type { SavedPatchSummary } from "../../documents/lib/api";
import { formatModified } from "../lib/dates";

interface Props {
  saved: SavedPatchSummary;
  moves: boolean;
  open: boolean;
  dirty: boolean;
  // Inside an open folder: drawn a step in, under its folder.
  nested?: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  // Where to show the menu of folders: below the Sposta button.
  onMove: (at: Position) => void;
  onDelete: () => void;
}

/** A saved patch of "Le mie patch": open it with a click, or rename, duplicate, move, delete. */
export function PatchRow(props: Props) {
  const { saved } = props;
  return (
    <li
      className={`group flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 pr-4 hover:bg-panel-head/60 ${props.nested ? "pl-10" : "pl-4"}`}
    >
      <button
        type="button"
        onClick={props.onOpen}
        aria-label={say(`Open ${saved.name}`, `Apri ${saved.name}`)}
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 text-left focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex max-w-full items-center gap-2">
          <span className="truncate text-[13.5px] text-ink">{saved.name}</span>
          {props.open && <OpenTag dirty={props.dirty} />}
        </span>
        <span className="flex items-center gap-3 text-[11.5px] text-ink-faint">
          <span>
            {say("Edited", "Modificata")} {formatModified(saved.updated_at)}
          </span>
          {saved.origin === "llm" && <span>{say("by the assistant", "dall'assistente")}</span>}
          <MovesTag moves={props.moves} />
        </span>
      </button>
      <span className="flex items-center gap-0.5">
        <RowAction
          onClick={props.onRename}
          label={say(`Rename ${saved.name}`, `Rinomina ${saved.name}`)}
        >
          {say("Rename", "Rinomina")}
        </RowAction>
        <RowAction
          onClick={props.onDuplicate}
          label={say(`Duplicate ${saved.name}`, `Duplica ${saved.name}`)}
        >
          {say("Duplicate", "Duplica")}
        </RowAction>
        <RowAction
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            props.onMove({ x: box.left, y: box.bottom + 4 });
          }}
          label={say(`Move ${saved.name}`, `Sposta ${saved.name}`)}
        >
          {say("Move", "Sposta")}
        </RowAction>
        <RowAction
          onClick={props.onDelete}
          label={say(`Delete ${saved.name}`, `Elimina ${saved.name}`)}
          danger
        >
          {say("Delete", "Elimina")}
        </RowAction>
      </span>
    </li>
  );
}

/** "aperta" on the patch the live patch has open, and whether it has unsaved changes. */
export function OpenTag({ dirty }: { dirty: boolean }) {
  return (
    <span className="shrink-0 rounded-[2px] bg-accent/12 px-1.5 py-px font-mono text-[9.5px] tracking-[0.08em] text-accent uppercase">
      {dirty ? say("open · not saved", "aperta · non salvata") : say("open", "aperta")}
    </span>
  );
}

/** A quiet action at the end of a row, brighter while the row is under the pointer. */
export function RowAction(props: {
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  label: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-label={props.label}
      className={`cursor-pointer rounded-block px-2 py-1 font-mono text-[10.5px] tracking-[0.06em] uppercase hover:bg-panel-head focus-visible:outline-1 focus-visible:outline-accent ${
        props.danger
          ? "text-ink-faint hover:text-danger group-hover:text-danger"
          : "text-ink-faint hover:text-ink group-hover:text-ink-muted"
      }`}
    >
      {props.children}
    </button>
  );
}
