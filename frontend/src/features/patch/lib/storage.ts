// The patch as a JSON file, in and out, and the copy an older piezo kept in this browser.
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";

// Before the live session the patch lived here: the first connection sends it to the server
// as the user's live patch, then forgets it.
const KEY = "piezo.patch";

/** The patch an older piezo left in this browser, if any and still valid. */
export function storedPatch(catalog: Catalog): Patch | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const parsed = parsePatch(JSON.parse(raw), catalog);
    return parsed.ok ? parsed.patch : null;
  } catch {
    // Storage blocked or the copy unreadable: the first template takes its place.
    return null;
  }
}

/** Forgets the patch kept in this browser, once the server has it. */
export function clearStoredPatch(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Blocked storage has nothing to clear.
  }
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
