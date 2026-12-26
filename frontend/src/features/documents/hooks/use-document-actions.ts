import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import type { AudioEngine } from "../../../audio/audio-engine";
import { ApiError, errorMessage } from "../../../lib/api-client";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { readPatchFile } from "../../patch/lib/storage";
import {
  newOnLive,
  openOnLive,
  renameSavedPatch,
  saveLive,
  saveLiveAs,
  type SavedPatchSummary,
} from "../lib/api";
import type { ReadyDemo } from "./use-demos";
import { LIBRARY_KEY } from "./use-library";
import { useReplacePatch } from "./use-replace-patch";

/** A dialog the document actions are waiting on. */
export type DocumentDialog =
  | { kind: "save-as"; initial: string; then?: () => void }
  | { kind: "rename"; id: string; initial: string }
  | { kind: "unsaved"; name: string; target: string; proceed: () => void }
  | { kind: "delete"; id: string; name: string };

/** A short line about the last action: what happened, or why it failed. */
export interface ActionNotice {
  text: string;
  error: boolean;
}

/** The name of the live patch for the user: its document's, or this one. */
export const untitled = () => say("Untitled patch", "Patch senza nome");

const NOTICE_MS = 5000;

interface Deps {
  session: PatchSession;
  catalog: Catalog;
  running: AudioEngine | null;
  // Called once a patch is open on the live session: the workspace takes over.
  onOpened: () => void;
}

const conflict = (error: unknown) => error instanceof ApiError && error.status === 409;

/**
 * What the user does with documents: open, new, import, save, save as, duplicate, rename,
 * delete, all on the server. Replacing the live patch over unsaved changes is refused there:
 * the user is asked, and the replacement runs again discarding them (still undoable).
 */
export function useDocumentActions({ session, catalog, running, onOpened }: Deps) {
  const client = useQueryClient();
  const replacer = useReplacePatch(session, running);
  const [dialog, setDialog] = useState<DocumentDialog | null>(null);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const { document } = session;
  const name = document.name ?? untitled();

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const refresh = () => void client.invalidateQueries({ queryKey: LIBRARY_KEY });
  const fail = (what: string, error: unknown) =>
    setNotice({ text: `${what}: ${errorMessage(error)}.`, error: true });

  // `run` replaces the live patch and resolves to the version that did it.
  const replaceAsking = (
    target: string,
    message: string,
    run: (discardUnsaved: boolean) => Promise<number>,
  ) => {
    const attempt = async (discard: boolean) => {
      try {
        await replacer.replace(message, () => run(discard));
        onOpened();
      } catch (error) {
        if (!discard && conflict(error)) {
          setDialog({ kind: "unsaved", name, target, proceed: () => void attempt(true) });
        } else {
          fail(say("Patch not opened", "Patch non aperta"), error);
        }
      }
    };
    // The page knows the document from the server: it asks first, and the 409 covers a change
    // made meanwhile by another page or client.
    if (document.dirty)
      setDialog({ kind: "unsaved", name, target, proceed: () => void attempt(true) });
    else void attempt(false);
  };

  const saveAs = async (newName: string) => {
    try {
      await saveLiveAs(newName);
      setNotice({ text: say(`Saved as ${newName}.`, `Salvata come ${newName}.`), error: false });
      refresh();
      return true;
    } catch (error) {
      fail(say("Patch not saved", "Patch non salvata"), error);
      return false;
    }
  };

  const askSaveAs = (then?: () => void) =>
    setDialog({ kind: "save-as", initial: document.name ?? "", then });

  // An untitled patch has nowhere to be saved: Save becomes Save as.
  const save = async (then?: () => void) => {
    if (document.id === null) return askSaveAs(then);
    try {
      const saved = await saveLive();
      setNotice({
        text: say(`Saved ${saved.name ?? name}.`, `Salvata ${saved.name ?? name}.`),
        error: false,
      });
      refresh();
      then?.();
    } catch (error) {
      if (conflict(error)) askSaveAs(then);
      else fail(say("Patch not saved", "Patch non salvata"), error);
    }
  };

  return {
    document,
    name,
    dialog,
    closeDialog: () => setDialog(null),
    notice,
    closeNotice: () => setNotice(null),
    report: (text: string, error = false) => setNotice({ text, error }),
    replaced: replacer,
    openSaved: (saved: SavedPatchSummary) =>
      replaceAsking(saved.name, say(`Opened ${saved.name}.`, `Aperta ${saved.name}.`), (discard) =>
        openOnLive({ patch_id: saved.id }, discard).then((r) => r.version),
      ),
    openDemo: (demo: ReadyDemo) =>
      replaceAsking(
        demo.title,
        say(`Opened the demo ${demo.title}.`, `Aperta la demo ${demo.title}.`),
        (discard) => openOnLive({ demo_id: demo.id }, discard).then((r) => r.version),
      ),
    // A moment's patch opens untitled, named after the moment until it is saved.
    openMoment: (moment: { id: string; name: string }) =>
      replaceAsking(
        moment.name,
        say(`Opened the patch of ${moment.name}.`, `Aperta la patch di ${moment.name}.`),
        (discard) => openOnLive({ moment_id: moment.id }, discard).then((r) => r.version),
      ),
    newEmpty: () =>
      replaceAsking(
        say("an empty patch", "una patch vuota"),
        say("New empty patch.", "Nuova patch vuota."),
        (discard) => newOnLive(null, discard).then((r) => r.version),
      ),
    // A file has no document: an untitled patch, then the file's content on it.
    importFile: async (file: File | undefined) => {
      if (!file) return;
      const result = await readPatchFile(file, catalog);
      if (!result.ok) return fail(say("Patch not imported", "Patch non importata"), result.error);
      const fileName = file.name.replace(/\.json$/i, "");
      replaceAsking(
        fileName,
        say(`Imported ${fileName}.`, `Importata ${fileName}.`),
        async (discard) => {
          const started = await newOnLive(null, discard);
          session.apply([{ op: "replace_patch", patch: result.patch }]);
          return started.version + 1;
        },
      );
    },
    save,
    saveAs,
    askSaveAs: () => askSaveAs(),
    duplicate: () => void saveAs(say(`${name} (copy)`, `${name} (copia)`)),
    rename: async (id: string, newName: string) => {
      try {
        await renameSavedPatch(id, newName);
        refresh();
        return true;
      } catch (error) {
        fail(say("Patch not renamed", "Patch non rinominata"), error);
        return false;
      }
    },
    // The untitled patch gets its first name by being saved.
    askRename: (id: string | null, current: string) =>
      id === null ? askSaveAs() : setDialog({ kind: "rename", id, initial: current }),
    askDelete: (saved: SavedPatchSummary) =>
      setDialog({ kind: "delete", id: saved.id, name: saved.name }),
  };
}

/** Everything the document actions offer, as the views and dialogs use it. */
export type DocumentActions = ReturnType<typeof useDocumentActions>;
