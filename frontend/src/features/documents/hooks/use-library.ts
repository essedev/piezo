import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { errorMessage } from "../../../lib/api-client";
import { uploadLegacyCopies } from "../../patch/lib/saved-patches";
import { browserLegacyCopies } from "../../patch/lib/storage";
import {
  createFolder,
  deleteFolder,
  deleteSavedPatch,
  duplicateSavedPatch,
  fetchFolders,
  fetchLibrary,
  movePatches,
  renameFolder,
  renameSavedPatch,
} from "../lib/api";

/** The query key of "My patches": every change to the library invalidates it. */
export const LIBRARY_KEY = ["library"] as const;

// Under the library's key: whatever refreshes the patches refreshes the folders too.
const FOLDERS_KEY = [...LIBRARY_KEY, "folders"] as const;

/** "My patches" from the server, with its folders, and every change to them. */
export function useLibrary() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: LIBRARY_KEY, queryFn: fetchLibrary });
  const folders = useQuery({ queryKey: FOLDERS_KEY, queryFn: fetchFolders });
  const settled = () => client.invalidateQueries({ queryKey: LIBRARY_KEY });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => renameSavedPatch(id, name),
    onSettled: settled,
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => duplicateSavedPatch(id),
    onSettled: settled,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteSavedPatch(id),
    onSettled: settled,
  });
  const createFolderMutation = useMutation({
    mutationFn: (name: string) => createFolder(name),
    onSettled: settled,
  });
  const renameFolderMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => renameFolder(id, name),
    onSettled: settled,
  });
  const deleteFolderMutation = useMutation({
    mutationFn: (id: string) => deleteFolder(id),
    onSettled: settled,
  });
  const move = useMutation({
    mutationFn: ({ ids, folderId }: { ids: string[]; folderId: string | null }) =>
      movePatches(ids, folderId),
    onSettled: settled,
  });
  return {
    query,
    folders,
    rename,
    duplicate,
    remove,
    createFolder: createFolderMutation,
    renameFolder: renameFolderMutation,
    deleteFolder: deleteFolderMutation,
    move,
  };
}

// One run per page load, even if the shell mounts twice (StrictMode, a new login).
let migration: Promise<string | null> | null = null;

/**
 * Moves the copies an older piezo kept in this browser to "My patches", once after login;
 * returns what the user should know about it, if anything.
 */
export function useLegacyMigration(catalog: Catalog): string | null {
  const client = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    migration ??= uploadLegacyCopies(browserLegacyCopies, catalog).then(
      (report) => {
        if (report.invalid === 0) return null;
        return report.invalid === 1
          ? say(
              "A copy saved in this browser was not a valid patch: it is not in My patches.",
              "Una copia salvata in questo browser non era una patch valida: non è in Le mie patch.",
            )
          : say(
              `${report.invalid} copies saved in this browser were not valid patches: they are not in My patches.`,
              `${report.invalid} copie salvate in questo browser non erano patch valide: non sono in Le mie patch.`,
            );
      },
      (error: unknown) =>
        say(
          `The copies saved in this browser are not in My patches yet (${errorMessage(error)}): I will try again next time you open the page.`,
          `Le copie salvate in questo browser non sono ancora in Le mie patch (${errorMessage(error)}): riprovo alla prossima apertura.`,
        ),
    );
    void migration.then((message) => {
      if (cancelled) return;
      setProblem(message);
      void client.invalidateQueries({ queryKey: LIBRARY_KEY });
    });
    return () => {
      cancelled = true;
    };
  }, [catalog, client]);
  return problem;
}
