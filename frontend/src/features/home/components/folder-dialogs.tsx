import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import { NameDialog } from "../../documents/components/document-dialogs";
import type { Folder } from "../../documents/lib/api";
import type { useLibrary } from "../../documents/hooks/use-library";

/** The folder dialog open in "Le mie patch", if any. */
export type FolderDialog =
  // A new folder; with patchId, that patch goes in it once it is made.
  | { kind: "new"; patchId?: string }
  | { kind: "rename"; folder: Folder }
  | { kind: "delete"; folder: Folder; count: number };

// The longest folder name the server takes (MAX_FOLDER_NAME in app/library/folders.py).
const MAX_FOLDER_NAME = 60;

interface Props {
  dialog: FolderDialog;
  library: ReturnType<typeof useLibrary>;
  onClose: () => void;
  // A patch went into a new folder: the section opens it.
  onFiled: (folderId: string) => void;
  // Tells the user what happened, as a notice of the main menu.
  report: (text: string, error?: boolean) => void;
}

/** New folder, rename and delete; a failure is reported, and a name dialog stays open. */
export function FolderDialogs({ dialog, library, onClose, onFiled, report }: Props) {
  const failed = (what: string) => (error: unknown) => {
    report(`${what}: ${errorMessage(error)}.`, true);
    return false;
  };
  if (dialog.kind === "new") {
    return (
      <NameDialog
        title="Nuova cartella"
        action="Crea"
        initial=""
        maxLength={MAX_FOLDER_NAME}
        onClose={onClose}
        onSubmit={(name) =>
          library.createFolder
            .mutateAsync(name)
            .then(async (folder) => {
              if (dialog.patchId) {
                await library.move.mutateAsync({ ids: [dialog.patchId], folderId: folder.id });
                onFiled(folder.id);
              }
              return true;
            })
            .catch(failed("Cartella non creata"))
        }
      />
    );
  }
  if (dialog.kind === "rename") {
    return (
      <NameDialog
        title="Rinomina la cartella"
        action="Rinomina"
        initial={dialog.folder.name}
        maxLength={MAX_FOLDER_NAME}
        onClose={onClose}
        onSubmit={(name) =>
          library.renameFolder
            .mutateAsync({ id: dialog.folder.id, name })
            .then(() => true)
            .catch(failed("Cartella non rinominata"))
        }
      />
    );
  }
  const { folder, count } = dialog;
  const held =
    count === 0
      ? "È vuota."
      : count === 1
        ? "La patch che contiene resta in Le mie patch, fuori dalle cartelle."
        : `Le ${count} patch che contiene restano in Le mie patch, fuori dalle cartelle.`;
  return (
    <Dialog title="Elimina la cartella" onClose={onClose}>
      <p className="text-[13px] leading-relaxed text-ink-muted">
        Eliminare la cartella <span className="text-ink">{folder.name}</span>? {held}
      </p>
      <DialogButtons>
        <DialogButton autoFocus onClick={onClose}>
          Annulla
        </DialogButton>
        <DialogButton
          tone="danger"
          onClick={() => {
            onClose();
            library.deleteFolder
              .mutateAsync(folder.id)
              .catch(failed(`Cartella ${folder.name} non eliminata`));
          }}
        >
          Elimina
        </DialogButton>
      </DialogButtons>
    </Dialog>
  );
}
