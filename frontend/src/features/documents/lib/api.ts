// The typed client of the document model: "Le mie patch" (/api/patches), the demos, and the
// document the live patch is linked to. What the backend serves today is called directly; the
// rest is marked PLACEHOLDER and done on the page with today's API until its endpoint lands.
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";
import { apiCall } from "../../../lib/api-client";
import { TEMPLATES } from "../../patch/lib/templates";

/** A saved patch as the list returns it: no graph, only the types of its modules. */
export interface SavedPatchSummary {
  id: string;
  name: string;
  origin: "user" | "llm";
  parent_id: string | null;
  created_at: string;
  updated_at: string;
  module_types: string[];
}

/** A saved patch with its graph, still to be checked against the catalog. */
export interface SavedPatchDetail extends Omit<SavedPatchSummary, "module_types"> {
  schema_version: number;
  graph: unknown;
}

/** A demo patch: a title, what it teaches, and the patch itself, unchecked. */
export interface Demo {
  id: string;
  name: string;
  description: string;
  patch: unknown;
}

/** The document the live patch is linked to; patchId null: never saved. */
export interface LiveDocument {
  patchId: string | null;
  // The saved patch's name, or the demo it started from; null when it has none.
  name: string | null;
  dirty: boolean;
}

const path = (id: string) => `/api/patches/${encodeURIComponent(id)}`;
const json = (body: unknown) => ({ body: JSON.stringify(body) });

/** The user's saved patches, newest first. */
export function fetchLibrary(): Promise<SavedPatchSummary[]> {
  return apiCall("/api/patches");
}

/** One saved patch with its graph. */
export function fetchSavedPatch(id: string): Promise<SavedPatchDetail> {
  return apiCall(path(id));
}

/** A saved patch's graph, checked against the catalog; throws with a message if invalid. */
export async function fetchSavedGraph(id: string, catalog: Catalog): Promise<Patch> {
  const parsed = parsePatch((await fetchSavedPatch(id)).graph, catalog);
  if (!parsed.ok) throw new Error(parsed.errors[0]);
  return parsed.patch;
}

/** Saves a patch as a new entry of the library, derived from parentId when given. */
export function createSavedPatch(
  name: string,
  graph: Patch,
  parentId: string | null = null,
): Promise<SavedPatchDetail> {
  return apiCall("/api/patches", { method: "POST", ...json({ name, graph, parent_id: parentId }) });
}

/** Renames a saved patch. */
export function renameSavedPatch(id: string, name: string): Promise<SavedPatchDetail> {
  return apiCall(path(id), { method: "PATCH", ...json({ name }) });
}

/** Deletes a saved patch (soft delete on the server). */
export function deleteSavedPatch(id: string): Promise<void> {
  return apiCall(path(id), { method: "DELETE" });
}

/** A copy of a saved patch under a new name, with the original as its parent. */
export async function duplicateSavedPatch(id: string, name: string): Promise<SavedPatchDetail> {
  const original = await fetchSavedPatch(id);
  return apiCall("/api/patches", {
    method: "POST",
    ...json({ name, graph: original.graph, parent_id: id }),
  });
}

/**
 * Writes the graph over a saved patch ("Salva"). PLACEHOLDER: the library has no overwrite yet,
 * so the page saves a new entry with the old one as parent and deletes the old one; the caller
 * relinks to the returned id. The backend's save of the live document replaces this.
 */
export async function overwriteSavedPatch(
  id: string,
  name: string,
  graph: Patch,
): Promise<SavedPatchDetail> {
  const saved = await createSavedPatch(name, graph, id);
  await deleteSavedPatch(id);
  return saved;
}

/** The demos, in their order. PLACEHOLDER: the bundled templates until /api/demos lands. */
export async function fetchDemos(): Promise<Demo[]> {
  return TEMPLATES.map(({ id, name, description, patch }) => ({ id, name, description, patch }));
}

/** A demo as a valid patch for this catalog; throws with a message if it is not one. */
export function demoPatch(demo: Demo, catalog: Catalog): Patch {
  const parsed = parsePatch(demo.patch, catalog);
  if (!parsed.ok) throw new Error(`demo "${demo.id}" non valida: ${parsed.errors[0]}`);
  return parsed.patch;
}
