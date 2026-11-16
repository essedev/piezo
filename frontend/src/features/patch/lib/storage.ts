// The patch survives reloads in local storage, and travels as a JSON file.
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";
import { DEFAULT_PATCH } from "./default-patch";

const KEY = "piezo.patch";

export interface LoadedPatch {
  patch: Patch;
  notice: string | null;
}

export function loadStoredPatch(catalog: Catalog): LoadedPatch {
  const fallback = { patch: defaultPatch(catalog) };
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return {
      patch: fallback.patch,
      notice: "Salvataggio locale non disponibile in questo browser.",
    };
  }
  if (raw === null) return { patch: fallback.patch, notice: null };
  try {
    const parsed = parsePatch(JSON.parse(raw), catalog);
    if (parsed.ok) return { patch: parsed.patch, notice: null };
    return {
      patch: fallback.patch,
      notice: `La patch salvata non era valida (${parsed.errors[0]}): riparto da quella iniziale.`,
    };
  } catch {
    return {
      patch: fallback.patch,
      notice: "La patch salvata era illeggibile: riparto da quella iniziale.",
    };
  }
}

// Whether the last save failed (private mode, quota), as a tiny store React can subscribe to.
let saveFailed = false;
const saveListeners = new Set<() => void>();

export function subscribeSaveStatus(listener: () => void): () => void {
  saveListeners.add(listener);
  return () => saveListeners.delete(listener);
}

export function lastSaveFailed(): boolean {
  return saveFailed;
}

export function storePatch(patch: Patch): void {
  let failed = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(patch));
  } catch {
    failed = true;
  }
  if (failed === saveFailed) return;
  saveFailed = failed;
  for (const listener of saveListeners) listener();
}

export function defaultPatch(catalog: Catalog): Patch {
  const parsed = parsePatch(DEFAULT_PATCH, catalog);
  if (!parsed.ok) throw new Error(`default patch is invalid: ${parsed.errors.join("; ")}`);
  return parsed.patch;
}

export function downloadPatch(patch: Patch): void {
  const blob = new Blob([`${JSON.stringify(patch, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "piezo-patch.json";
  link.click();
  URL.revokeObjectURL(url);
}

export async function readPatchFile(
  file: File,
  catalog: Catalog,
): Promise<{ ok: true; patch: Patch } | { ok: false; error: string }> {
  try {
    const parsed = parsePatch(JSON.parse(await file.text()), catalog);
    return parsed.ok ? parsed : { ok: false, error: parsed.errors.join("; ") };
  } catch {
    return { ok: false, error: "il file non è JSON valido" };
  }
}
