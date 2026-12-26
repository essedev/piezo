// The patch as a JSON file, in and out, and what an older piezo kept in this browser: the live
// patch and the copies of "My patches", both now on the server.
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";
import type { LegacyCopy, LegacyStore } from "./saved-patches";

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

const COPIES_KEY = "piezo.saved-patches";
// Ids of the copies already on the server, so an interrupted migration does not repeat them.
const MOVED_KEY = "piezo.saved-patches.moved";

function readArray(key: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Storage blocked or unreadable: there is nothing to move.
    return [];
  }
}

function isLegacyCopy(value: unknown): value is LegacyCopy {
  const copy = value as Partial<LegacyCopy> | null;
  return (
    typeof copy === "object" &&
    copy !== null &&
    typeof copy.id === "string" &&
    typeof copy.savedAt === "number" &&
    Number.isFinite(copy.savedAt)
  );
}

/** The copies of "My patches" an older piezo kept in this browser's storage. */
export const browserLegacyCopies: LegacyStore = {
  read: () => readArray(COPIES_KEY).filter(isLegacyCopy),
  moved: () => new Set(readArray(MOVED_KEY).filter((id) => typeof id === "string")),
  markMoved(id) {
    const moved = this.moved();
    moved.add(id);
    try {
      localStorage.setItem(MOVED_KEY, JSON.stringify([...moved]));
    } catch {
      // The copy may then be uploaded again on the next run: a duplicate, never a loss.
    }
  },
  clear() {
    try {
      localStorage.removeItem(COPIES_KEY);
      localStorage.removeItem(MOVED_KEY);
    } catch {
      // Blocked storage has nothing to clear.
    }
  },
};

/** The file name for a patch: its name in lowercase ASCII words, or "piezo-patch". */
export function patchFileName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "piezo-patch"}.json`;
}

/** Saves the patch as a JSON file the browser downloads, named after the patch. */
export function downloadPatch(patch: Patch, name = ""): void {
  const blob = new Blob([`${JSON.stringify(patch, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = patchFileName(name);
  link.click();
  URL.revokeObjectURL(url);
}

/** The patch in a JSON file, checked against the catalog. */
export async function readPatchFile(
  file: File,
  catalog: Catalog,
): Promise<{ ok: true; patch: Patch } | { ok: false; error: string }> {
  try {
    const parsed = parsePatch(JSON.parse(await file.text()), catalog);
    return parsed.ok ? parsed : { ok: false, error: parsed.errors.join("; ") };
  } catch {
    return { ok: false, error: say("the file is not valid JSON", "il file non è JSON valido") };
  }
}
