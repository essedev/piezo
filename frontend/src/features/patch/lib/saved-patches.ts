// The sound of a patch as a comparable string, and the move of "Le mie patch" an older piezo
// kept in the browser to the server, once after login (uploadLegacyCopies).
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, parsePatch, type Patch } from "@engine/patch";
import { ApiError } from "../../../lib/api-client";
import { createSavedPatch } from "../../documents/lib/api";

/** The sound of a patch as a canonical string: order of modules, cables and params ignored. */
export function soundSignature(patch: Patch): string {
  const modules = [...patch.modules]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => [m.id, m.type, Object.entries(m.params).sort(([a], [b]) => a.localeCompare(b))]);
  const cables = patch.cables.map(cableKey).sort();
  return JSON.stringify([modules, cables]);
}

const copyDateFormat = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** The name of a copy made at this time (epoch ms). */
export function copyName(at: number): string {
  return `Patch del ${copyDateFormat.format(at)}`;
}

/** A copy that an older piezo kept in this browser's storage. */
export interface LegacyCopy {
  id: string;
  savedAt: number; // epoch ms
  patch: unknown;
}

/** Where the legacy copies are read and marked as moved: the browser's storage in the app. */
export interface LegacyStore {
  read(): LegacyCopy[];
  moved(): Set<string>;
  markMoved(id: string): void;
  clear(): void;
}

/** How a migration of legacy copies went. */
export interface LegacyReport {
  uploaded: number;
  // Copies the catalog or the server refused: they could never be loaded again.
  invalid: number;
}

/**
 * Moves the legacy copies to the server, oldest first so the list keeps their order, and
 * forgets them only once every copy is handled. Each upload is marked as it succeeds: a run
 * cut short (network, closed tab) resumes where it stopped instead of uploading twice. A
 * copy that is not a valid patch is dropped; any other failure stops the run and throws.
 */
export async function uploadLegacyCopies(
  store: LegacyStore,
  catalog: Catalog,
  create: (name: string, graph: Patch) => Promise<unknown> = createSavedPatch,
): Promise<LegacyReport> {
  const report: LegacyReport = { uploaded: 0, invalid: 0 };
  const copies = store.read();
  if (copies.length === 0) return report;
  const moved = store.moved();
  const pending = copies.filter((c) => !moved.has(c.id)).sort((a, b) => a.savedAt - b.savedAt);
  for (const copy of pending) {
    const parsed = parsePatch(copy.patch, catalog);
    if (!parsed.ok) {
      report.invalid += 1;
      store.markMoved(copy.id);
      continue;
    }
    try {
      await create(copyName(copy.savedAt), parsed.patch);
      report.uploaded += 1;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 422)) throw error;
      report.invalid += 1;
    }
    store.markMoved(copy.id);
  }
  store.clear();
  return report;
}
