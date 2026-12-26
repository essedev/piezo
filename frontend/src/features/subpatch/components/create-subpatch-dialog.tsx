import { useState } from "react";
import { say } from "@engine/locale";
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
    <Dialog title={say("Make a sub-patch", "Crea sub-patch")} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) create();
        }}
      >
        <p className="text-[12.5px] leading-relaxed text-ink-muted">
          {ids.length === 1
            ? say("The module you chose becomes", "Il modulo scelto diventa")
            : say(
                `The ${ids.length} modules you chose become`,
                `I ${ids.length} moduli scelti diventano`,
              )}{" "}
          {say(
            "a single module: the cables that go in and out pass through its jacks.",
            "un modulo solo: i cavi che entrano ed escono passano dalle sue prese.",
          )}
        </p>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          {say("Name", "Nome")}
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
            {say("Sub-patch not made:", "Sub-patch non creata:")} {failed}.
          </p>
        )}
        <DialogButtons>
          <DialogButton type="button" onClick={onClose}>
            {say("Cancel", "Annulla")}
          </DialogButton>
          <DialogButton tone="main" type="submit" disabled={!valid}>
            {say("Create", "Crea")}
          </DialogButton>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
