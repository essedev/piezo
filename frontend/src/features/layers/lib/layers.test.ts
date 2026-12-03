import { describe, expect, it } from "vitest";
import { cableKey, type Cable, type Patch } from "@engine/patch";
import { catalog } from "../../../test/catalog";
import {
  LISTEN_ALL,
  flatten,
  layersOf,
  pruned,
  silencedCables,
  type ListeningState,
} from "./layers";

const wire = (from: string, to: string): Cable => {
  const [fm, fp] = from.split(".");
  const [tm, tp] = to.split(".");
  return { from: { module: fm, port: fp }, to: { module: tm, port: tp } };
};

function patch(modules: Record<string, string>, cables: Cable[], frames = {}): Patch {
  const ids = Object.keys(modules);
  return {
    schema_version: 4,
    modules: ids.map((id) => ({ id, type: modules[id], params: {} })),
    cables,
    layout: {
      modules: Object.fromEntries(ids.map((id, i) => [id, { x: i * 300, y: 0 }])),
      frames,
    },
  };
}

// Bass (osc into a filter) and lead into a mixer, the mixer and the drum summed in a second
// one, then a reverb into the speakers; an LFO moves the filter.
const song = patch(
  {
    "cristallo-1": "osc",
    "prisma-1": "ladder",
    "cristallo-2": "osc",
    "fiume-1": "mixer",
    "tamburo-1": "drum",
    "fiume-2": "mixer",
    "grotta-1": "reverb",
    "marea-1": "lfo",
    "altoparlante-1": "output",
  },
  [
    wire("cristallo-1.out", "prisma-1.in"),
    wire("marea-1.out", "prisma-1.cutoff_cv"),
    wire("prisma-1.out", "fiume-1.in1"),
    wire("cristallo-2.out", "fiume-1.in2"),
    wire("fiume-1.left", "fiume-2.in1"),
    wire("tamburo-1.out", "fiume-2.in2"),
    wire("fiume-2.left", "grotta-1.in"),
    wire("grotta-1.left", "altoparlante-1.left"),
    wire("grotta-1.right", "altoparlante-1.right"),
  ],
);

const state = (s: Partial<ListeningState>): ListeningState => ({ ...LISTEN_ALL, ...s });

describe("layers", () => {
  it("finds the layers where sounds are summed, nested as they are mixed", () => {
    const layers = layersOf(song, catalog);
    const shape = (list: typeof layers): unknown =>
      list.map((l) => ({ id: l.id, title: l.title, children: shape(l.children) }));
    expect(shape(layers)).toEqual([
      {
        id: "fiume-1>fiume-2",
        title: "Fiume 1",
        children: [
          { id: "prisma-1>fiume-1", title: "Cristallo 1", children: [] },
          { id: "cristallo-2>fiume-1", title: "Cristallo 2", children: [] },
        ],
      },
      { id: "tamburo-1>fiume-2", title: "Tamburo 1", children: [] },
    ]);
  });

  it("names a layer by the frame that holds it", () => {
    const framed = {
      ...song,
      layout: {
        ...song.layout,
        frames: { basso: { title: "Basso", x: -10, y: -10, width: 400, height: 200 } },
      },
    };
    const bass = flatten(layersOf(framed, catalog)).find((l) => l.id === "prisma-1>fiume-1");
    expect(bass?.title).toBe("Basso");
  });

  it("makes each speaker a layer when there are several", () => {
    const two = patch({ a: "osc", b: "osc", "out-a": "output", "out-b": "output" }, [
      wire("a.out", "out-a.left"),
      wire("b.out", "out-b.left"),
    ]);
    expect(layersOf(two, catalog).map((l) => l.id)).toEqual(["out-a>", "out-b>"]);
  });

  it("has no layers when one sound reaches the speakers", () => {
    const one = patch({ a: "osc", f: "ladder", out: "output" }, [
      wire("a.out", "f.in"),
      wire("f.out", "out.left"),
      wire("f.out", "out.right"),
    ]);
    expect(layersOf(one, catalog)).toEqual([]);
  });

  it("silences what is not in solo, keeping the way up to the speakers", () => {
    const layers = layersOf(song, catalog);
    const silenced = silencedCables(layers, state({ soloed: new Set(["cristallo-2>fiume-1"]) }));
    expect([...silenced].sort()).toEqual(
      [wire("prisma-1.out", "fiume-1.in1"), wire("tamburo-1.out", "fiume-2.in2")]
        .map(cableKey)
        .sort(),
    );
  });

  it("keeps everything inside a layer in solo", () => {
    const layers = layersOf(song, catalog);
    const silenced = silencedCables(layers, state({ soloed: new Set(["fiume-1>fiume-2"]) }));
    expect([...silenced]).toEqual([cableKey(wire("tamburo-1.out", "fiume-2.in2"))]);
  });

  it("ignores a solo on a layer the patch no longer has", () => {
    const layers = layersOf(song, catalog);
    expect(silencedCables(layers, state({ soloed: new Set(["gone>fiume-2"]) })).size).toBe(0);
  });

  it("forgets the cables, layers and probe the patch lost", () => {
    const layers = layersOf(song, catalog);
    const drum = cableKey(wire("tamburo-1.out", "fiume-2.in2"));
    const before = state({
      muted: new Set([drum, "gone.out>x.in"]),
      soloed: new Set(["gone>fiume-2"]),
      probe: { module: "gone", port: "out" },
    });
    const after = pruned(before, song, layers);
    expect([...after.muted]).toEqual([drum]);
    expect(after.soloed.size).toBe(0);
    expect(after.probe).toBeNull();
    expect(pruned(after, song, layers)).toBe(after);
  });
});
