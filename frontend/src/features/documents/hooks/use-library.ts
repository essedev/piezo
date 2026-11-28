import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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

/** The query key of "Le mie patch": every change to the library invalidates it. */
export const LIBRARY_KEY = ["library"] as const;

// Under the library's key: whatever refreshes the patches refreshes the folders too.
const FOLDERS_KEY = [...LIBRARY_KEY, "folders"] as const;

/** "Le mie patch" from the server, with its folders, and every change to them. */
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
 * Moves the copies an older piezo kept in this browser to "Le mie patch", once after login;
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
          ? "Una copia salvata in questo browser non era una patch valida: non è in Le mie patch."
          : `${report.invalid} copie salvate in questo browser non erano patch valide: non sono in Le mie patch.`;
      },
      (error: unknown) =>
        `Le copie salvate in questo browser non sono ancora in Le mie patch (${errorMessage(error)}): riprovo alla prossima apertura.`,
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
