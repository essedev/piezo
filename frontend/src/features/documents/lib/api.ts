// The typed client of the document model (docs/features/live-session.md #HTTP API of the
// document): "My patches" under /api/patches, the demos, and the live document under
// /api/live, which opens, starts, saves and saves as on the server. The page learns the
// resulting patch and document from the live session, like every other page of the user.
import type { Text } from "@engine/locale";
import type { Patch } from "@engine/patch";
import { apiCall } from "../../../lib/api-client";
import type { LiveDocument } from "../../patch/lib/live-session";

/** A saved patch as the list returns it: no graph, only the types of its modules. */
export interface SavedPatchSummary {
  id: string;
  name: string;
  origin: "user" | "llm";
  parent_id: string | null;
  // The folder that holds it, null outside every folder.
  folder_id: string | null;
  created_at: string;
  updated_at: string;
  module_types: string[];
}

/** A saved patch with its graph, still to be checked against the catalog. */
export interface SavedPatchDetail extends Omit<SavedPatchSummary, "module_types"> {
  schema_version: number;
  graph: unknown;
}

/** A demo: its title and what it teaches, in both languages, and the types of its modules. */
export interface Demo {
  id: string;
  title: Text;
  description: Text;
  module_types: string[];
}

/** The live document as the HTTP API returns it, with the version of the live patch. */
export interface LiveDocumentState extends LiveDocument {
  version: number;
}

/** What to open on the live patch: a saved patch, a demo or the patch of a saved moment. */
export type OpenTarget = { patch_id: string } | { demo_id: string } | { moment_id: string };

const path = (id: string) => `/api/patches/${encodeURIComponent(id)}`;
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

/** The user's saved patches, last saved first. */
export function fetchLibrary(): Promise<SavedPatchSummary[]> {
  return apiCall("/api/patches");
}

/** One saved patch with its graph. */
export function fetchSavedPatch(id: string): Promise<SavedPatchDetail> {
  return apiCall(path(id));
}

/** Saves a patch as a new entry of the library (the move of an older piezo's copies). */
export function createSavedPatch(name: string, graph: Patch): Promise<SavedPatchDetail> {
  return apiCall("/api/patches", post({ name, graph }));
}

/** Renames a saved patch; the pages hear it when it is the open document. */
export function renameSavedPatch(id: string, name: string): Promise<SavedPatchDetail> {
  return apiCall(path(id), { method: "PATCH", body: JSON.stringify({ name }) });
}

/** Deletes a saved patch (soft delete); the open document becomes untitled and unsaved. */
export function deleteSavedPatch(id: string): Promise<void> {
  return apiCall(path(id), { method: "DELETE" });
}

/** A copy of a saved patch, child of the original; "<name> (copy)" without a name, in the page's language. */
export function duplicateSavedPatch(id: string, name?: string): Promise<SavedPatchDetail> {
  return apiCall(`${path(id)}/duplicate`, post(name === undefined ? {} : { name }));
}

/** A folder of the library: one level, a name unique among the user's folders. */
export interface Folder {
  id: string;
  name: string;
  created_at: string;
}

const folderPath = (id: string) => `/api/folders/${encodeURIComponent(id)}`;

/** The user's folders, by name. */
export function fetchFolders(): Promise<Folder[]> {
  return apiCall("/api/folders");
}

/** A new folder; 409 when the name is taken. */
export function createFolder(name: string): Promise<Folder> {
  return apiCall("/api/folders", post({ name }));
}

/** Renames a folder; 409 when another folder has the name. */
export function renameFolder(id: string, name: string): Promise<Folder> {
  return apiCall(folderPath(id), { method: "PATCH", body: JSON.stringify({ name }) });
}

/** Deletes a folder (soft): its patches stay, out of any folder. */
export function deleteFolder(id: string): Promise<void> {
  return apiCall(folderPath(id), { method: "DELETE" });
}

/** Puts patches in a folder, or out of every folder with null; all or none. Not a save. */
export function movePatches(patchIds: string[], folderId: string | null): Promise<void> {
  return apiCall("/api/patches/move", post({ patch_ids: patchIds, folder_id: folderId }));
}

/** The demos, in the order of the manifest. */
export function fetchDemos(): Promise<Demo[]> {
  return apiCall("/api/demos");
}

/**
 * Opens a saved patch, a demo or a moment's patch on the live patch, as one undoable change. Unsaved changes
 * refuse it with a 409 unless discardUnsaved says to drop them.
 */
export function openOnLive(target: OpenTarget, discardUnsaved = false): Promise<LiveDocumentState> {
  return apiCall("/api/live/open", post({ ...target, discard_unsaved: discardUnsaved }));
}

/** Starts an untitled patch, empty or from a demo; 409 over unsaved changes, as openOnLive. */
export function newOnLive(
  demoId: string | null,
  discardUnsaved = false,
): Promise<LiveDocumentState> {
  const demo = demoId === null ? {} : { demo_id: demoId };
  return apiCall("/api/live/new", post({ ...demo, discard_unsaved: discardUnsaved }));
}

/** Writes the live patch over the open document; 409 when it is untitled. */
export function saveLive(): Promise<LiveDocumentState> {
  return apiCall("/api/live/save", post({}));
}

/** Saves the live patch as a new document, child of the open one, and opens it. */
export function saveLiveAs(name: string): Promise<LiveDocumentState> {
  return apiCall("/api/live/save-as", post({ name }));
}
