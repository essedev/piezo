import type { UseQueryResult } from "@tanstack/react-query";
import type { Catalog } from "@engine/piezo_engine";
import { errorMessage } from "../../../lib/api-client";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import { MovesTag } from "../../documents/components/moves-tag";
import type { DocumentActions } from "../../documents/hooks/use-document-actions";
import type { SavedPatchSummary } from "../../documents/lib/api";
import { formatModified } from "../lib/dates";
import { Section, SectionNote } from "./section";

interface Props {
  query: UseQueryResult<SavedPatchSummary[]>;
  catalog: Catalog;
  actions: DocumentActions;
  // A copy under a new name, with the original as parent.
  onDuplicate: (saved: SavedPatchSummary) => void;
}

/** "Le mie patch": every saved patch with open, rename, duplicate and delete. */
export function LibrarySection({ query, catalog, actions, onDuplicate }: Props) {
  const { document } = actions;
  const list = query.data;
  return (
    <Section title="Le mie patch" count={list?.length}>
      {query.isPending && <SectionNote>Carico le tue patch…</SectionNote>}
      {query.isError && !list && (
        <SectionNote error>
          Le mie patch non disponibili: {errorMessage(query.error)}.{" "}
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="cursor-pointer text-ink underline underline-offset-2 hover:text-accent"
          >
            Riprova
          </button>
        </SectionNote>
      )}
      {list?.length === 0 && (
        <SectionNote>
          Non hai ancora patch salvate. Apri una demo o parti da una patch vuota, poi salvala con
          File, Salva.
        </SectionNote>
      )}
      {list && list.length > 0 && (
        <ul aria-label="Le mie patch" className="divide-y divide-line/60">
          {list.map((saved) => (
            <Row
              key={saved.id}
              saved={saved}
              moves={movesOnItsOwn(
                { modules: saved.module_types.map((type) => ({ type })) },
                catalog,
              )}
              open={saved.id === document.patchId}
              dirty={saved.id === document.patchId && document.dirty}
              onOpen={() => actions.openSaved(saved)}
              onRename={() => actions.askRename(saved.id, saved.name)}
              onDuplicate={() => onDuplicate(saved)}
              onDelete={() => actions.askDelete(saved)}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function Row(props: {
  saved: SavedPatchSummary;
  moves: boolean;
  open: boolean;
  dirty: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { saved } = props;
  return (
    <li className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-panel-head/60">
      <button
        type="button"
        onClick={props.onOpen}
        aria-label={`Apri ${saved.name}`}
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 text-left focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex max-w-full items-center gap-2">
          <span className="truncate text-[13.5px] text-ink">{saved.name}</span>
          {props.open && <OpenTag dirty={props.dirty} />}
        </span>
        <span className="flex items-center gap-3 text-[11.5px] text-ink-faint">
          <span>Modificata {formatModified(saved.updated_at)}</span>
          {saved.origin === "llm" && <span>dall'assistente</span>}
          <MovesTag moves={props.moves} />
        </span>
      </button>
      <span className="flex items-center gap-0.5">
        <RowAction onClick={props.onRename} label={`Rinomina ${saved.name}`}>
          Rinomina
        </RowAction>
        <RowAction onClick={props.onDuplicate} label={`Duplica ${saved.name}`}>
          Duplica
        </RowAction>
        <RowAction onClick={props.onDelete} label={`Elimina ${saved.name}`} danger>
          Elimina
        </RowAction>
      </span>
    </li>
  );
}

function OpenTag({ dirty }: { dirty: boolean }) {
  return (
    <span className="shrink-0 rounded-[2px] bg-accent/12 px-1.5 py-px font-mono text-[9.5px] tracking-[0.08em] text-accent uppercase">
      {dirty ? "aperta · non salvata" : "aperta"}
    </span>
  );
}

function RowAction(props: {
  onClick: () => void;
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
