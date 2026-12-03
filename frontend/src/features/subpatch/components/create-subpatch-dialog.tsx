import { useState } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { DEFINITION_NAME_MAX, type Patch } from "@engine/patch";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import type { Operation } from "../../patch/lib/operations";
import { SelectionError, subPatchFromSelection } from "../lib/subpatch";

interface Props {
  patch: Patch;
  catalog: Catalog;
  ids: string[];
  apply: (ops: Operation[]) => void;
  onClose: () => void;
}

/** Closes the selected modules in a new sub-patch, after asking its name. */
export function CreateSubPatchDialog({ patch, catalog, ids, apply, onClose }: Props) {
  const [name, setName] = useState("Sub-patch");
  const [failed, setFailed] = useState<string | null>(null);
  const create = () => {
    try {
      const made = subPatchFromSelection(patch, catalog, ids, name.trim());
      apply(made.ops);
      onClose();
    } catch (error) {
      if (!(error instanceof SelectionError)) throw error;
      setFailed(error.message);
    }
  };
  const valid = name.trim().length > 0;
  return (
    <Dialog title="Crea sub-patch" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) create();
        }}
      >
        <p className="text-[12.5px] leading-relaxed text-ink-muted">
          {ids.length === 1
            ? "Il modulo scelto diventa"
            : `I ${ids.length} moduli scelti diventano`}{" "}
          un modulo solo: i cavi che entrano ed escono passano dalle sue prese.
        </p>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          Nome
          <input
            autoFocus
            value={name}
            maxLength={DEFINITION_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            className="rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
        </label>
        {failed && (
          <p role="alert" className="text-[12px] text-danger">
            Sub-patch non creata: {failed}.
          </p>
        )}
        <DialogButtons>
          <DialogButton type="button" onClick={onClose}>
            Annulla
          </DialogButton>
          <DialogButton tone="main" type="submit" disabled={!valid}>
            Crea
          </DialogButton>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
