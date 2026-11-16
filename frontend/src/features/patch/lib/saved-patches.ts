// "Le mie patch": the user's saved patches on the server (/api/patches), with a small store the
// menu reads. Replacing the patch with a template keeps a copy of the user's own work here,
// unless the newest copy already sounds the same. The copies an older piezo kept in the
// browser move here once, after login (uploadLegacyCopies).
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, parsePatch, type Patch } from "@engine/patch";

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

/** A failed call to the API, with a message for the user and the HTTP status (0: no answer). */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const UNREACHABLE = "il server non risponde";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    // Unsafe requests must declare a JSON body: the backend refuses anything else (CSRF check).
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...init.headers },
    });
  } catch {
    throw new ApiError(UNREACHABLE, 0);
  }
  if (response.ok) return (await response.json()) as T;
  if (response.status === 401) throw new ApiError("accesso scaduto, rientra", 401);
  let detail: unknown = null;
  try {
    detail = ((await response.json()) as { detail?: unknown }).detail;
  } catch {
    // Not JSON (a proxy error page): the status says enough.
  }
  const message = typeof detail === "string" ? detail : `errore ${response.status} del server`;
  throw new ApiError(message, response.status);
}

/** The user's saved patches, newest first. */
export function fetchSavedPatches(): Promise<SavedPatchSummary[]> {
  return call("/api/patches");
}

/** One saved patch with its graph. */
export function fetchSavedPatch(id: string): Promise<SavedPatchDetail> {
  return call(`/api/patches/${encodeURIComponent(id)}`);
}

/** Saves a patch in the user's library. */
export function createSavedPatch(name: string, graph: Patch): Promise<SavedPatchDetail> {
  return call("/api/patches", { method: "POST", body: JSON.stringify({ name, graph }) });
}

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

/** The message of an error, for the user. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What the menu shows: the list once loaded, and a problem to report if any. */
export interface SavedPatchesState {
  list: SavedPatchSummary[] | null;
  loading: boolean;
  error: string | null;
}

let state: SavedPatchesState = { list: null, loading: false, error: null };
const listeners = new Set<() => void>();
// Graphs never change on the server (only names do), so a fetched one is good forever.
const graphs = new Map<string, Patch>();

function setState(next: Partial<SavedPatchesState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** The current state of the store. */
export function savedPatchesState(): SavedPatchesState {
  return state;
}

/** Calls the listener at every change of the store; returns the unsubscribe. */
export function subscribeSavedPatches(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reloads the list from the server; a failure stays in the state, never thrown. */
export async function refreshSavedPatches(): Promise<void> {
  setState({ loading: true });
  try {
    setState({ list: await fetchSavedPatches(), loading: false, error: null });
  } catch (error) {
    setState({ loading: false, error: `Le mie patch non disponibili: ${errorMessage(error)}` });
  }
}

/** The graph of a saved patch, checked against the catalog; throws with a message if invalid. */
export async function loadSavedGraph(id: string, catalog: Catalog): Promise<Patch> {
  const cached = graphs.get(id);
  if (cached) return cached;
  const parsed = parsePatch((await fetchSavedPatch(id)).graph, catalog);
  if (!parsed.ok) throw new Error(parsed.errors[0]);
  graphs.set(id, parsed.patch);
  return parsed.patch;
}

function remember(saved: SavedPatchDetail, patch: Patch) {
  graphs.set(saved.id, patch);
  const summary: SavedPatchSummary = {
    id: saved.id,
    name: saved.name,
    origin: saved.origin,
    parent_id: saved.parent_id,
    created_at: saved.created_at,
    updated_at: saved.updated_at,
    module_types: patch.modules.map((m) => m.type),
  };
  setState({ list: [summary, ...(state.list ?? [])] });
}

let copies: Promise<unknown> = Promise.resolve();

/**
 * Keeps a copy of the user's patch on the server; resolves once it is there, false when the
 * newest copy already sounds the same. Copies run one at a time, so two quick template loads
 * cannot both miss each other's copy.
 */
export function keepCopy(patch: Patch, catalog: Catalog, now = Date.now()): Promise<boolean> {
  const run = copies.then(async () => {
    if (state.list === null) setState({ list: await fetchSavedPatches(), error: null });
    const newest = state.list?.[0];
    if (newest) {
      const graph = await loadSavedGraph(newest.id, catalog).catch(() => null);
      if (graph && soundSignature(graph) === soundSignature(patch)) return false;
    }
    remember(await createSavedPatch(copyName(now), patch), patch);
    return true;
  });
  copies = run.catch(() => undefined);
  return run;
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

let opening: Promise<void> | null = null;

/**
 * Opens the library of the user who just logged in: moves the legacy copies, then loads the
 * list. One run at a time, so a double mount cannot upload the copies twice.
 */
export function openSavedPatches(catalog: Catalog, legacy: LegacyStore): Promise<void> {
  opening ??= (async () => {
    setState({ list: null, loading: true, error: null });
    let problem: string | null = null;
    try {
      const report = await uploadLegacyCopies(legacy, catalog);
      if (report.invalid > 0) {
        problem =
          report.invalid === 1
            ? "Una copia salvata in questo browser non era una patch valida: non è in Le mie patch."
            : `${report.invalid} copie salvate in questo browser non erano patch valide: non sono in Le mie patch.`;
      }
    } catch (error) {
      problem = `Le copie salvate in questo browser non sono ancora in Le mie patch (${errorMessage(error)}): riprovo alla prossima apertura.`;
    }
    await refreshSavedPatches();
    // A list that did not load says more than the migration that failed with it.
    if (problem && !state.error) setState({ error: problem });
  })().finally(() => {
    opening = null;
  });
  return opening;
}
