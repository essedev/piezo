// The layers of a patch, read from its graph, and which cables to silence so the user hears
// only some of them. Pure: the workspace keeps the state, the engine silences the cables.
import type { Catalog } from "@engine/piezo_engine";
import { cableKey, moduleSpec, type Cable, type Patch, type PortRef } from "@engine/patch";
import { modulesInside } from "../../canvas/lib/frames";

/**
 * A layer: the sound one module brings to a point where several sounds are summed (a mixer,
 * the speakers, an input with more cables). Muting it silences its cables into that point;
 * the layers summed further up are its children.
 */
export interface Layer {
  id: string;
  // The module at the head of the layer, and the one it is summed in ("" for the speakers,
  // when the patch has more than one).
  source: string;
  merge: string;
  cables: string[];
  // Where its sound starts: the first module up the chain with no sound coming in.
  origin: string;
  title: string;
  children: Layer[];
}

/** What the user isolates: cables muted by key, layers in solo by id, an output alone. */
export interface ListeningState {
  muted: ReadonlySet<string>;
  soloed: ReadonlySet<string>;
  probe: PortRef | null;
}

/** Nothing isolated: the whole patch plays. */
export const LISTEN_ALL: ListeningState = { muted: new Set(), soloed: new Set(), probe: null };

/** Whether the user hears less than the whole patch. */
export function isolating(state: ListeningState): boolean {
  return state.muted.size > 0 || state.soloed.size > 0 || state.probe !== null;
}

/**
 * The layers of the patch, as a tree from the speakers up. Only sound counts: a cable from an
 * audio output into an audio input. A module reached twice (a cycle, a sound split and summed
 * again) belongs to the first layer that reaches it.
 */
export function layersOf(patch: Patch, catalog: Catalog): Layer[] {
  const types = new Map(patch.modules.map((m) => [m.id, m.type]));
  const sound = patch.cables.filter((cable) => carriesSound(cable, types, catalog));
  const into = (id: string) => sound.filter((c) => c.to.module === id);
  const seen = new Set<string>();

  const layer = (source: string, merge: string, cables: Cable[]): Layer => {
    seen.add(source);
    const children = above(source);
    return {
      id: `${source}>${merge}`,
      source,
      merge,
      cables: cables.map(cableKey),
      origin: children.length > 0 ? source : originOf(source, into),
      title: "",
      children,
    };
  };
  // The layers summed at or above a module: up its chain to the first point with more sources.
  const above = (id: string): Layer[] => {
    let current = id;
    for (;;) {
      const cables = into(current);
      const sources = [...new Set(cables.map((c) => c.from.module))].filter((s) => !seen.has(s));
      if (sources.length === 0) return [];
      if (sources.length === 1) {
        current = sources[0];
        seen.add(current);
        continue;
      }
      return sources.map((s) =>
        layer(
          s,
          current,
          cables.filter((c) => c.from.module === s),
        ),
      );
    }
  };

  const speakers = patch.modules.filter((m) => m.type === "output").map((m) => m.id);
  let roots: Layer[];
  if (speakers.length > 1) {
    roots = speakers.map((id) =>
      layer(
        id,
        "",
        patch.cables.filter((c) => c.to.module === id),
      ),
    );
  } else {
    speakers.forEach((id) => seen.add(id));
    roots = speakers.length === 1 ? above(speakers[0]) : [];
  }
  name(roots, patch, catalog);
  return roots;
}

/** Every layer of the tree, parents before their children. */
export function flatten(layers: Layer[]): Layer[] {
  return layers.flatMap((l) => [l, ...flatten(l.children)]);
}

/**
 * The cables to silence: the ones muted by hand, and with a solo every layer that is not in
 * solo, does not hold one and is not inside one. A solo on a layer that no longer exists is
 * ignored, so it never silences the whole patch.
 */
export function silencedCables(layers: Layer[], state: ListeningState): Set<string> {
  const silenced = new Set(state.muted);
  const soloed = new Set(flatten(layers).filter((l) => state.soloed.has(l.id)));
  if (soloed.size === 0) return silenced;
  const holds = (l: Layer): boolean => soloed.has(l) || l.children.some(holds);
  const walk = (list: Layer[]) => {
    for (const l of list) {
      if (soloed.has(l)) continue;
      if (holds(l)) walk(l.children);
      else l.cables.forEach((key) => silenced.add(key));
    }
  };
  walk(layers);
  return silenced;
}

/** Whether every cable of the layer is muted by hand. */
export function layerMuted(layer: Layer, state: ListeningState): boolean {
  return layer.cables.length > 0 && layer.cables.every((key) => state.muted.has(key));
}

/** The state without what the patch no longer has: cables, layers, the probed output. */
export function pruned(state: ListeningState, patch: Patch, layers: Layer[]): ListeningState {
  const cables = new Set(patch.cables.map(cableKey));
  const ids = new Set(flatten(layers).map((l) => l.id));
  const muted = [...state.muted].filter((key) => cables.has(key));
  const soloed = [...state.soloed].filter((id) => ids.has(id));
  const probe =
    state.probe && patch.modules.some((m) => m.id === state.probe?.module) ? state.probe : null;
  if (muted.length === state.muted.size && soloed.length === state.soloed.size) {
    return probe === state.probe ? state : { ...state, probe };
  }
  return { muted: new Set(muted), soloed: new Set(soloed), probe };
}

/** "Cristallo 2" for cristallo-2: the name the user reads on the device, with its number. */
export function moduleName(patch: Patch, catalog: Catalog, id: string): string {
  const type = patch.modules.find((m) => m.id === id)?.type;
  const label = type ? moduleSpec(catalog, type)?.label : undefined;
  const number = /-(\d+)$/.exec(id)?.[1];
  return label ? (number ? `${label} ${number}` : label) : id;
}

function carriesSound(cable: Cable, types: Map<string, string>, catalog: Catalog): boolean {
  const from = moduleSpec(catalog, types.get(cable.from.module) ?? "");
  const to = moduleSpec(catalog, types.get(cable.to.module) ?? "");
  const output = from?.outputs.find((p) => p.id === cable.from.port);
  const input = to?.inputs.find((p) => p.id === cable.to.port);
  return output?.signal === "audio" && input?.signal === "audio";
}

function originOf(id: string, into: (id: string) => Cable[]): string {
  const visited = new Set([id]);
  let current = id;
  for (;;) {
    const sources = [...new Set(into(current).map((c) => c.from.module))];
    if (sources.length !== 1 || visited.has(sources[0])) return current;
    current = sources[0];
    visited.add(current);
  }
}

// A layer is named by the frame that holds its head or its origin, else by its origin; when
// two layers summed in the same point would read the same, the head tells them apart.
function name(layers: Layer[], patch: Patch, catalog: Catalog): void {
  const frames = Object.values(patch.layout.frames ?? {}).map((f) => ({
    title: f.title,
    modules: new Set(modulesInside(patch, f)),
  }));
  const frameOf = (id: string) => frames.find((f) => f.modules.has(id))?.title;
  for (const l of layers) {
    l.title = frameOf(l.source) ?? frameOf(l.origin) ?? moduleName(patch, catalog, l.origin);
  }
  const titles = layers.map((l) => l.title);
  layers.forEach((l, i) => {
    const head = moduleName(patch, catalog, l.source);
    if (titles.filter((t) => t === titles[i]).length > 1 && l.title !== head) {
      l.title = `${l.title} · ${head}`;
    }
  });
  for (const l of layers) name(l.children, patch, catalog);
}
