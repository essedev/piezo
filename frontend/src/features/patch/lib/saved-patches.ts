// "Le mie patch": copies of the user's patches kept in local storage, so replacing the patch
// with a template never loses work. A copy is made only when the patch differs from every
// template, and the list keeps the most recent ones.
import { cableKey, type Patch } from "@engine/patch";

const KEY = "piezo.saved-patches";
export const MAX_SAVED = 20;

/** A copy of a patch, with when it was made. */
export interface SavedPatch {
  id: string;
  savedAt: number; // epoch ms
  patch: Patch;
}

/** The sound of a patch as a canonical string: order of modules, cables and params ignored. */
export function soundSignature(patch: Patch): string {
  const modules = [...patch.modules]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => [m.id, m.type, Object.entries(m.params).sort(([a], [b]) => a.localeCompare(b))]);
  const cables = patch.cables.map(cableKey).sort();
  return JSON.stringify([modules, cables]);
}

/** The list with a new copy on top, unless the newest copy already sounds the same. */
export function withCopy(list: SavedPatch[], copy: SavedPatch): SavedPatch[] {
  if (list[0] && soundSignature(list[0].patch) === soundSignature(copy.patch)) return list;
  return [copy, ...list].slice(0, MAX_SAVED);
}

const savedAtFormat = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** How a saved copy is named in the menu. */
export function savedName(saved: SavedPatch): string {
  return `Patch del ${savedAtFormat.format(saved.savedAt)}`;
}

let cache: SavedPatch[] | null = null;
const listeners = new Set<() => void>();

/** The saved copies, newest first. */
export function savedPatches(): SavedPatch[] {
  if (cache) return cache;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(parsed) ? (parsed as SavedPatch[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

export function subscribeSavedPatches(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Keeps a copy of the patch; false when the browser refuses to store it. */
export function keepCopy(patch: Patch, now = Date.now()): boolean {
  const next = withCopy(savedPatches(), { id: `p${now}`, savedAt: now, patch });
  if (next === cache) return true;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  cache = next;
  for (const listener of listeners) listener();
  return true;
}
