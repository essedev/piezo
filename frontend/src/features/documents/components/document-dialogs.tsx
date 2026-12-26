import { useState } from "react";
import { say } from "@engine/locale";
import type { DocumentActions } from "../hooks/use-document-actions";
import { SHORTCUTS, shortcutLabel } from "../../workspace/lib/shortcuts";
import { Dialog, DialogButton, DialogButtons } from "./dialog";

interface Props {
  actions: DocumentActions;
  // Deletes a saved patch from the library; a failure is reported by the caller.
  onDelete: (id: string) => Promise<void>;
}

/** The dialog the document actions are waiting on, if any. */
export function DocumentDialogs({ actions, onDelete }: Props) {
  const { dialog, closeDialog } = actions;
  if (!dialog) return null;
  switch (dialog.kind) {
    case "save-as":
      return (
        <NameDialog
          title={say("Save as", "Salva come")}
          action={say("Save", "Salva")}
          initial={dialog.initial}
          onClose={closeDialog}
          onSubmit={async (name) => {
            const ok = await actions.saveAs(name);
            if (ok) dialog.then?.();
            return ok;
          }}
        />
      );
    case "rename":
      return (
        <NameDialog
          title={say("Rename", "Rinomina")}
          action={say("Rename", "Rinomina")}
          initial={dialog.initial}
          onClose={closeDialog}
          onSubmit={(name) => actions.rename(dialog.id, name)}
        />
      );
    case "unsaved":
      return (
        <Dialog title={say("Unsaved changes", "Modifiche non salvate")} onClose={closeDialog}>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            <span className="text-ink">{dialog.name}</span>{" "}
            {say(
              "has unsaved changes. Save them before opening",
              "ha modifiche non salvate. Vuoi salvarle prima di aprire",
            )}{" "}
            <span className="text-ink">{dialog.target}</span>
            {say(
              "? If you don't, you can get them back right after with",
              "? Se non le salvi puoi riaverle subito dopo con",
            )}{" "}
            {shortcutLabel(SHORTCUTS.undo)}.
          </p>
          <DialogButtons>
            <DialogButton onClick={closeDialog}>{say("Cancel", "Annulla")}</DialogButton>
            <DialogButton
              onClick={() => {
                closeDialog();
                dialog.proceed();
              }}
            >
              {say("Don't save", "Non salvare")}
            </DialogButton>
            <DialogButton
              tone="main"
              autoFocus
              onClick={() => {
                closeDialog();
                void actions.save(dialog.proceed);
              }}
            >
              {say("Save", "Salva")}
            </DialogButton>
          </DialogButtons>
        </Dialog>
      );
    case "delete":
      return (
        <Dialog title={say("Delete patch", "Elimina patch")} onClose={closeDialog}>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {say("Delete", "Eliminare")} <span className="text-ink">{dialog.name}</span>{" "}
            {say(
              "from My patches? This cannot be undone.",
              "da Le mie patch? Non si può annullare.",
            )}
          </p>
          <DialogButtons>
            <DialogButton autoFocus onClick={closeDialog}>
              {say("Cancel", "Annulla")}
            </DialogButton>
            <DialogButton
              tone="danger"
              onClick={async () => {
                closeDialog();
                await onDelete(dialog.id);
              }}
            >
              {say("Delete", "Elimina")}
            </DialogButton>
          </DialogButtons>
        </Dialog>
      );
  }
}

const MAX_NAME = 120;

/** A dialog that asks for a name; onSubmit says whether it worked, and only then it closes. */
export function NameDialog(props: {
  title: string;
  action: string;
  initial: string;
  maxLength?: number;
  onClose: () => void;
  onSubmit: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const clean = name.trim().replace(/\s+/g, " ");
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!clean || busy) return;
          setBusy(true);
          const ok = await props.onSubmit(clean);
          setBusy(false);
          if (ok) props.onClose();
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
            {say("Name", "Nome")}
          </span>
          <input
            autoFocus
            value={name}
            maxLength={props.maxLength ?? MAX_NAME}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => event.target.select()}
            className="rounded-block border border-line-strong bg-surface px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
        </label>
        <DialogButtons>
          <DialogButton onClick={props.onClose}>{say("Cancel", "Annulla")}</DialogButton>
          <DialogButton type="submit" tone="main" disabled={!clean || busy}>
            {busy ? say("Wait…", "Attendi…") : props.action}
          </DialogButton>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
