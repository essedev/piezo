import { useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import type { Position } from "@engine/patch";
import { errorMessage } from "../../../lib/api-client";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import type { DocumentActions } from "../../documents/hooks/use-document-actions";
import type { useLibrary } from "../../documents/hooks/use-library";
import type { SavedPatchSummary } from "../../documents/lib/api";
import { useOpenFolders } from "../hooks/use-open-folders";
import { groupLibrary } from "../lib/library-groups";
import { FolderDialogs, type FolderDialog } from "./folder-dialogs";
import { FolderHeader } from "./folder-header";
import { MoveMenu } from "./move-menu";
import { PatchRow } from "./patch-row";
import { Section, SectionNote } from "./section";

interface Props {
  library: ReturnType<typeof useLibrary>;
  catalog: Catalog;
  actions: DocumentActions;
  // A copy under a new name, with the original as parent.
  onDuplicate: (saved: SavedPatchSummary) => void;
}

/**
 * "My patches": every saved patch with open, rename, duplicate, move and delete, grouped in
 * folders once the user has some; the patches in none come last.
 */
export function LibrarySection({ library, catalog, actions, onDuplicate }: Props) {
  const { query } = library;
  const { document } = actions;
  const list = query.data;
  const folders = library.folders.data ?? [];
  const [open, setOpen] = useOpenFolders();
  const [moving, setMoving] = useState<{ saved: SavedPatchSummary; at: Position } | null>(null);
  const [dialog, setDialog] = useState<FolderDialog | null>(null);

  const row = (saved: SavedPatchSummary, nested: boolean) => (
    <PatchRow
      key={saved.id}
      saved={saved}
      nested={nested}
      moves={movesOnItsOwn({ modules: saved.module_types.map((type) => ({ type })) }, catalog)}
      open={saved.id === document.id}
      dirty={saved.id === document.id && document.dirty}
      onOpen={() => actions.openSaved(saved)}
      onRename={() => actions.askRename(saved.id, saved.name)}
      onDuplicate={() => onDuplicate(saved)}
      onMove={(at) => setMoving({ saved, at })}
      onDelete={() => actions.askDelete(saved)}
    />
  );
  // The folder a patch goes into opens, so the patch does not vanish from sight.
  const move = (saved: SavedPatchSummary, folderId: string | null) =>
    library.move
      .mutateAsync({ ids: [saved.id], folderId })
      .then(() => folderId && setOpen(folderId, true))
      .catch((error: unknown) =>
        actions.report(
          say(
            `${saved.name} not moved: ${errorMessage(error)}.`,
            `${saved.name} non spostata: ${errorMessage(error)}.`,
          ),
          true,
        ),
      );

  const groups = list && groupLibrary(list, folders);
  return (
    <Section
      title={say("My patches", "Le mie patch")}
      count={list?.length}
      action={
        list && (
          <button
            type="button"
            onClick={() => setDialog({ kind: "new" })}
            className="cursor-pointer rounded-block px-1.5 py-0.5 font-mono text-[10px] tracking-[0.08em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink focus-visible:outline-1 focus-visible:outline-accent"
          >
            {say("+ New folder", "+ Nuova cartella")}
          </button>
        )
      }
    >
      {query.isPending && (
        <SectionNote>{say("Loading your patches…", "Carico le tue patch…")}</SectionNote>
      )}
      {query.isError && !list && (
        <SectionNote error>
          {say("My patches not available:", "Le mie patch non disponibili:")}{" "}
          {errorMessage(query.error)}.{" "}
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="cursor-pointer text-ink underline underline-offset-2 hover:text-accent"
          >
            {say("Try again", "Riprova")}
          </button>
        </SectionNote>
      )}
      {library.folders.isError && list && (
        <SectionNote error>
          {say("Folders not available:", "Cartelle non disponibili:")}{" "}
          {errorMessage(library.folders.error)}.
        </SectionNote>
      )}
      {list?.length === 0 && folders.length === 0 && (
        <SectionNote>
          {say(
            "You have no saved patches yet. Open a demo or start from an empty patch, then save it with File, Save.",
            "Non hai ancora patch salvate. Apri una demo o parti da una patch vuota, poi salvala con File, Salva.",
          )}
        </SectionNote>
      )}
      {groups && groups.folders.length === 0 && groups.loose.length > 0 && (
        <ul aria-label={say("My patches", "Le mie patch")} className="divide-y divide-line/60">
          {groups.loose.map((saved) => row(saved, false))}
        </ul>
      )}
      {groups && groups.folders.length > 0 && (
        <ul aria-label={say("My patches", "Le mie patch")} className="divide-y divide-line/60">
          {groups.folders.map(({ folder, patches }) => {
            const isOpen = open.has(folder.id);
            const holds = patches.find((p) => p.id === document.id);
            return (
              <li
                key={folder.id}
                aria-label={say(`Folder ${folder.name}`, `Cartella ${folder.name}`)}
              >
                <FolderHeader
                  name={folder.name}
                  count={patches.length}
                  open={isOpen}
                  holdsOpen={holds !== undefined}
                  dirty={holds !== undefined && document.dirty}
                  onToggle={() => setOpen(folder.id, !isOpen)}
                  onRename={() => setDialog({ kind: "rename", folder })}
                  onDelete={() => setDialog({ kind: "delete", folder, count: patches.length })}
                />
                {isOpen && (
                  <ul className="divide-y divide-line/60 border-t border-line/60">
                    {patches.map((saved) => row(saved, true))}
                    {patches.length === 0 && (
                      <li className="py-2.5 pr-4 pl-10 text-[12px] text-ink-faint">
                        {say(
                          "Empty: use Move on a patch to put it here.",
                          "Vuota: con Sposta, su una patch, la metti qui.",
                        )}
                      </li>
                    )}
                  </ul>
                )}
              </li>
            );
          })}
          {groups.loose.length > 0 && (
            <li aria-label={say("Outside the folders", "Fuori dalle cartelle")}>
              <p className="bg-panel-head/40 px-4 py-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
                {say("Outside the folders", "Fuori dalle cartelle")}
              </p>
              <ul className="divide-y divide-line/60 border-t border-line/60">
                {groups.loose.map((saved) => row(saved, false))}
              </ul>
            </li>
          )}
        </ul>
      )}
      {moving && (
        <MoveMenu
          at={moving.at}
          name={moving.saved.name}
          current={moving.saved.folder_id}
          folders={folders}
          onMove={(folderId) => void move(moving.saved, folderId)}
          onNewFolder={() => setDialog({ kind: "new", patchId: moving.saved.id })}
          onClose={() => setMoving(null)}
        />
      )}
      {dialog && (
        <FolderDialogs
          dialog={dialog}
          library={library}
          onClose={() => setDialog(null)}
          onFiled={(folderId) => setOpen(folderId, true)}
          report={actions.report}
        />
      )}
    </Section>
  );
}
