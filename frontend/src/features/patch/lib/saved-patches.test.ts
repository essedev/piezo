import { afterEach, describe, expect, it, vi } from "vitest";
import type { Patch } from "@engine/patch";
import { catalog } from "../../../test/catalog";
import { applyOperations } from "./operations";
import { defaultPatch } from "./default-patch";
import {
  ApiError,
  copyName,
  createSavedPatch,
  keepCopy,
  savedPatchesState,
  soundSignature,
  uploadLegacyCopies,
  type LegacyCopy,
  type LegacyStore,
} from "./saved-patches";

const start = defaultPatch(catalog);
const tuned = (value: number) =>
  applyOperations(
    start,
    [{ op: "set_param", module: "cristallo-1", param: "tune", value }],
    catalog,
  ).patch;

// The browser's storage, in memory: what a run leaves is what the next run reads.
function memoryStore(copies: LegacyCopy[]) {
  const data = { copies: [...copies], moved: new Set<string>(), cleared: false };
  const store: LegacyStore = {
    read: () => (data.cleared ? [] : data.copies),
    moved: () => new Set(data.moved),
    markMoved: (id) => void data.moved.add(id),
    clear: () => {
      data.cleared = true;
      data.moved.clear();
    },
  };
  return { store, data };
}

// The server, at the fetch boundary: a list, and the POSTs it receives.
function fakeServer() {
  const posted: { name: string; graph: Patch }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { name: string; graph: Patch };
      posted.push(body);
      const id = `id-${posted.length}`;
      return Response.json(
        { id, origin: "user", parent_id: null, created_at: "", updated_at: "", ...body },
        { status: 201 },
      );
    }
    if (url === "/api/patches") return Response.json([]);
    return Response.json({ detail: "patch non trovata" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { posted, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saved patches", () => {
  it("ignore order and layout when comparing sounds", () => {
    const moved = applyOperations(
      start,
      [{ op: "move_module", id: "cristallo-1", position: { x: 999, y: 999 } }],
      catalog,
    ).patch;
    const reordered = { ...start, modules: [...start.modules].reverse() };
    expect(soundSignature(moved)).toBe(soundSignature(start));
    expect(soundSignature(reordered)).toBe(soundSignature(start));
    expect(soundSignature(tuned(3))).not.toBe(soundSignature(start));
  });

  it("keep a copy unless the newest one already sounds the same", async () => {
    const { posted } = fakeServer();
    expect(await keepCopy(tuned(3), catalog, 0)).toBe(true);
    expect(posted).toHaveLength(1);
    expect(posted[0].name).toBe(copyName(0));
    // Same sound, another layout: nothing new to keep.
    const moved = applyOperations(
      tuned(3),
      [{ op: "move_module", id: "cristallo-1", position: { x: 5, y: 5 } }],
      catalog,
    ).patch;
    expect(await keepCopy(moved, catalog)).toBe(false);
    expect(await keepCopy(tuned(4), catalog)).toBe(true);
    expect(posted).toHaveLength(2);
    expect(savedPatchesState().list?.map((p) => p.id)).toEqual(["id-2", "id-1"]);
    expect(savedPatchesState().list?.[0].module_types).toEqual(start.modules.map((m) => m.type));
  });

  it("surface the server's message, or say it did not answer", async () => {
    const detail = 'patch non valida: module "x" has unknown type "y"';
    vi.stubGlobal("fetch", async () => Response.json({ detail }, { status: 422 }));
    await expect(createSavedPatch("x", start)).rejects.toEqual(new ApiError(detail, 422));
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    await expect(createSavedPatch("x", start)).rejects.toMatchObject({
      message: "errore 502 del server",
      status: 502,
    });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(createSavedPatch("x", start)).rejects.toMatchObject({ status: 0 });
  });
});

describe("legacy copies", () => {
  const copy = (n: number, patch: unknown = tuned(n)): LegacyCopy => ({
    id: `p${n}`,
    savedAt: n * 60_000,
    patch,
  });

  it("move to the server oldest first, then leave the browser", async () => {
    const { store, data } = memoryStore([copy(3), copy(1), copy(2)]);
    const create = vi.fn(async (_name: string, _graph: Patch) => undefined);
    expect(await uploadLegacyCopies(store, catalog, create)).toEqual({ uploaded: 3, invalid: 0 });
    expect(create.mock.calls.map(([name]) => name)).toEqual(
      [1, 2, 3].map((n) => copyName(n * 60_000)),
    );
    expect(data.cleared).toBe(true);
  });

  it("resume after an interrupted run without uploading a copy twice", async () => {
    const { store, data } = memoryStore([copy(1), copy(2), copy(3)]);
    const create = vi
      .fn<(name: string, graph: Patch) => Promise<unknown>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError("il server non risponde", 0));
    await expect(uploadLegacyCopies(store, catalog, create)).rejects.toThrow("non risponde");
    expect(data.cleared).toBe(false);
    expect(data.moved).toEqual(new Set(["p1"]));

    create.mockReset().mockResolvedValue(undefined);
    expect(await uploadLegacyCopies(store, catalog, create)).toEqual({ uploaded: 2, invalid: 0 });
    expect(create.mock.calls.map(([, graph]) => soundSignature(graph))).toEqual(
      [2, 3].map((n) => soundSignature(tuned(n))),
    );
    expect(data.cleared).toBe(true);
  });

  it("drop the copies that are not valid patches, and count them", async () => {
    const { store, data } = memoryStore([copy(1, { modules: "nope" }), copy(2), copy(3)]);
    const create = vi
      .fn<(name: string, graph: Patch) => Promise<unknown>>()
      .mockRejectedValueOnce(new ApiError("patch non valida", 422))
      .mockResolvedValueOnce(undefined);
    expect(await uploadLegacyCopies(store, catalog, create)).toEqual({ uploaded: 1, invalid: 2 });
    expect(create).toHaveBeenCalledTimes(2);
    expect(data.cleared).toBe(true);
  });

  it("do nothing when there are none", async () => {
    const { store, data } = memoryStore([]);
    const create = vi.fn(async () => undefined);
    expect(await uploadLegacyCopies(store, catalog, create)).toEqual({ uploaded: 0, invalid: 0 });
    expect(create).not.toHaveBeenCalled();
    expect(data.cleared).toBe(false);
  });
});
