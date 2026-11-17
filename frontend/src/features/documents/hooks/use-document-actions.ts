import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { PATCH_SCHEMA_VERSION, type Patch } from "@engine/patch";
import type { AudioEngine } from "../../../audio/audio-engine";
import { errorMessage } from "../../../lib/api-client";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { readPatchFile } from "../../patch/lib/storage";
import {
  createSavedPatch,
  fetchSavedGraph,
  overwriteSavedPatch,
  renameSavedPatch,
  type SavedPatchSummary,
} from "../lib/api";
import type { ReadyDemo } from "./use-demos";
import { LIBRARY_KEY } from "./use-library";
import type { LiveDocumentState } from "./use-live-document";
import { useReplacePatch } from "./use-replace-patch";

/** A dialog the document actions are waiting on. */
export type DocumentDialog =
  | { kind: "save-as"; initial: string; then?: () => void }
  | { kind: "rename"; id: string | null; initial: string }
  | { kind: "unsaved"; name: string; target: string; proceed: () => void }
  | { kind: "delete"; id: string; name: string };

/** A short line about the last action: what happened, or why it failed. */
export interface ActionNotice {
  text: string;
  error: boolean;
}

/** The name of the live patch for the user: its document's, or a placeholder. */
export const UNTITLED = "Patch senza nome";

const NOTICE_MS = 5000;
const EMPTY: Patch = {
  schema_version: PATCH_SCHEMA_VERSION,
  modules: [],
  cables: [],
  layout: { modules: {} },
};

interface Deps {
  session: PatchSession;
  catalog: Catalog;
  running: AudioEngine | null;
  live: LiveDocumentState;
  // Called once a patch is open on the live session: the workspace takes over.
  onOpened: () => void;
}

/**
 * What the user does with documents: open, new, import, save, save as, duplicate, rename,
 * delete. Replacing the live patch asks first when it has unsaved changes, and stays undoable.
 */
export function useDocumentActions({ session, catalog, running, live, onOpened }: Deps) {
  const client = useQueryClient();
  const replacer = useReplacePatch(session, running);
  const [dialog, setDialog] = useState<DocumentDialog | null>(null);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const { document } = live;
  const name = document.name ?? UNTITLED;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const refresh = () => void client.invalidateQueries({ queryKey: LIBRARY_KEY });
  const fail = (what: string, error: unknown) =>
    setNotice({ text: `${what}: ${errorMessage(error)}.`, error: true });

  // Unsaved changes are asked about before they leave the live patch; undo would still bring
  // them back, but a document model says it out loud.
  const guard = (target: string, proceed: () => void) => {
    if (document.dirty) setDialog({ kind: "unsaved", name, target, proceed });
    else proceed();
  };

  const open = async (
    graph: Patch,
    patchId: string | null,
    docName: string | null,
    message: string,
  ) => {
    await replacer.replace(graph, message);
    live.link(patchId, docName, graph);
    onOpened();
  };

  const saveAs = async (newName: string) => {
    try {
      const saved = await createSavedPatch(newName, session.patch, document.patchId);
      live.link(saved.id, saved.name, session.patch);
      setNotice({ text: `Salvata come ${saved.name}.`, error: false });
      refresh();
      return true;
    } catch (error) {
      fail("Patch non salvata", error);
      return false;
    }
  };

  const save = async (then?: () => void) => {
    if (document.patchId === null) {
      setDialog({ kind: "save-as", initial: document.name ?? "", then });
      return;
    }
    try {
      const saved = await overwriteSavedPatch(document.patchId, name, session.patch);
      live.link(saved.id, saved.name, session.patch);
      setNotice({ text: `Salvata ${saved.name}.`, error: false });
      refresh();
      then?.();
    } catch (error) {
      fail("Patch non salvata", error);
    }
  };

  const rename = async (id: string | null, newName: string) => {
    try {
      if (id !== null) await renameSavedPatch(id, newName);
      if (id === document.patchId) live.rename(newName);
      refresh();
      return true;
    } catch (error) {
      fail("Patch non rinominata", error);
      return false;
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
      guard(saved.name, () => {
        fetchSavedGraph(saved.id, catalog).then(
          (graph) => open(graph, saved.id, saved.name, `Aperta ${saved.name}.`),
          (error: unknown) => fail("Patch non aperta", error),
        );
      }),
    openDemo: (demo: ReadyDemo) =>
      guard(
        demo.name,
        () => void open(demo.graph, null, demo.name, `Aperta la demo ${demo.name}.`),
      ),
    newEmpty: () =>
      guard("una patch vuota", () => void open(EMPTY, null, null, "Nuova patch vuota.")),
    importFile: async (file: File | undefined) => {
      if (!file) return;
      const result = await readPatchFile(file, catalog);
      if (!result.ok) return fail("Patch non importata", result.error);
      const fileName = file.name.replace(/\.json$/i, "");
      guard(fileName, () => void open(result.patch, null, fileName, `Importata ${fileName}.`));
    },
    save,
    saveAs,
    askSaveAs: () => setDialog({ kind: "save-as", initial: document.name ?? "" }),
    duplicate: () => void saveAs(`${name} (copia)`),
    rename,
    askRename: (id: string | null, current: string) =>
      setDialog({ kind: "rename", id, initial: current }),
    askDelete: (saved: SavedPatchSummary) =>
      setDialog({ kind: "delete", id: saved.id, name: saved.name }),
    // The live patch outlives a deleted document: it is simply no longer saved anywhere.
    deleted: (id: string) => {
      if (id === document.patchId) live.unlink();
    },
  };
}

/** Everything the document actions offer, as the views and dialogs use it. */
export type DocumentActions = ReturnType<typeof useDocumentActions>;
