// Unrolling: a patch with sub-patches becomes the modules and cables the engine knows
// (docs/features/subpatch.md #Srotolamento). Erasable TypeScript only: Node runs this file.
// Mirrors backend/app/patch/unroll.py; the shared cases in contracts/unroll keep the two aligned.
import {
  INLET,
  MAX_AMOUNT,
  OUTLET,
  SUB_PREFIX,
  cableKey,
  type Cable,
  type Patch,
  type PatchModule,
  type PatchSound,
} from "./patch.ts";

/**
 * A patch unrolled: what the engine plays, the problems that keep it from playing, and for each
 * cable of the patch the unrolled cables it became part of (by key), so what the user mutes on
 * the canvas is muted in the engine.
 */
export interface Unrolled {
  sound: PatchSound;
  errors: string[];
  cablesOf: Map<string, string[]>;
}

// One end of a cable while unrolling: a module the engine knows, with its port, or the jack of
// an instance (an inlet or an outlet) that a signal goes through.
type End = { kind: "module"; module: string; port: string } | { kind: "jack"; key: string };

interface Edge {
  from: End;
  to: End;
  amount?: number;
  // The key of the patch's own cable this edge is, for a cable outside sub-patches.
  key?: string;
}

/** The id an inner module of an instance takes in the unrolled patch. */
export function unrolledId(instance: string, inner: string): string {
  return `${instance}/${inner}`;
}

/** The definition id of a sub-patch instance's type, or null for any other module. */
export function definitionOf(module: Pick<PatchModule, "type">): string | null {
  return module.type.startsWith(SUB_PREFIX) ? module.type.slice(SUB_PREFIX.length) : null;
}

/**
 * The sound of a patch with its sub-patches unrolled: each inner module of an instance becomes
 * "<instance>/<module>", inlets and outlets disappear and the cables through them join, so a
 * cable into an inlet and one out of it become one cable. Modules keep their place (an
 * instance's modules where the instance was); the engine orders them by id anyway.
 */
export function unrollPatch(patch: Patch): Unrolled {
  const definitions = patch.definitions ?? {};
  const instances = new Map<string, string>();
  const modules: PatchModule[] = [];
  const edges: Edge[] = [];
  for (const m of patch.modules) {
    const definition = definitionOf(m);
    if (definition === null) {
      modules.push({ id: m.id, type: m.type, params: { ...m.params } });
      continue;
    }
    const inside = definitions[definition]?.patch;
    if (!inside) continue;
    instances.set(m.id, definition);
    const jacks = new Map(inside.modules.map((inner) => [inner.id, inner.type]));
    for (const inner of inside.modules) {
      if (inner.type === INLET || inner.type === OUTLET) continue;
      const id = unrolledId(m.id, inner.id);
      modules.push({ id, type: inner.type, params: { ...inner.params } });
    }
    for (const c of inside.cables) {
      const from: End =
        jacks.get(c.from.module) === INLET
          ? { kind: "jack", key: `${m.id}>${c.from.module}` }
          : { kind: "module", module: unrolledId(m.id, c.from.module), port: c.from.port };
      const to: End =
        jacks.get(c.to.module) === OUTLET
          ? { kind: "jack", key: `${m.id}<${c.to.module}` }
          : { kind: "module", module: unrolledId(m.id, c.to.module), port: c.to.port };
      edges.push({ from, to, amount: c.amount });
    }
  }
  for (const c of patch.cables) {
    const from: End = instances.has(c.from.module)
      ? { kind: "jack", key: `${c.from.module}<${c.from.port}` }
      : { kind: "module", module: c.from.module, port: c.from.port };
    const to: End = instances.has(c.to.module)
      ? { kind: "jack", key: `${c.to.module}>${c.to.port}` }
      : { kind: "module", module: c.to.module, port: c.to.port };
    edges.push({ from, to, amount: c.amount, key: cableKey(c) });
  }

  const leaving = new Map<string, Edge[]>();
  for (const e of edges) {
    if (e.from.kind !== "jack") continue;
    const list = leaving.get(e.from.key) ?? [];
    list.push(e);
    leaving.set(e.from.key, list);
  }
  const cables: Cable[] = [];
  const index = new Map<string, number>();
  const errors: string[] = [];
  const cablesOf = new Map<string, string[]>();
  const emit = (
    from: End & { kind: "module" },
    to: End & { kind: "module" },
    amount: number | undefined,
    through: string[],
  ) => {
    const cable: Cable = {
      from: { module: from.module, port: from.port },
      to: { module: to.module, port: to.port },
    };
    if (amount !== undefined) cable.amount = amount;
    const key = cableKey(cable);
    for (const original of through) {
      const list = cablesOf.get(original) ?? [];
      if (!list.includes(key)) list.push(key);
      cablesOf.set(original, list);
    }
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, cables.length);
      cables.push(cable);
      return;
    }
    const twin = cables[at];
    if (twin.amount === undefined || amount === undefined) {
      errors.push(`the sub-patches send ${key} twice into the same input`);
      return;
    }
    const sum = twin.amount + amount;
    if (Math.abs(sum) > MAX_AMOUNT) {
      errors.push(`the sub-patches add up cable ${key} to amount ${sum}, outside ±${MAX_AMOUNT}`);
    }
    twin.amount = sum;
  };
  // From a module's output, through any jacks, to every module input it reaches.
  const follow = (
    source: End & { kind: "module" },
    edge: Edge,
    seen: Set<string>,
    through: string[],
  ) => {
    const path = edge.key === undefined ? through : [...through, edge.key];
    if (edge.to.kind === "module") return emit(source, edge.to, edge.amount, path);
    if (seen.has(edge.to.key)) return;
    const next = new Set(seen).add(edge.to.key);
    for (const out of leaving.get(edge.to.key) ?? []) follow(source, out, next, path);
  };
  for (const e of edges) {
    if (e.from.kind === "module") follow(e.from, e, new Set(), []);
  }
  return { sound: { modules, cables }, errors, cablesOf };
}

/**
 * A parameter change of the patch as changes of the unrolled patch: a module outside sub-patches
 * and an unrolled inner module ("<instance>/<module>") are the same module; anything else is
 * not a parameter the engine has, and gives none.
 */
export function unrolledParams(
  patch: Patch,
  module: string,
  param: string,
  value: number,
): { module: string; param: string; value: number }[] {
  const slash = module.indexOf("/");
  if (slash < 0) {
    const m = patch.modules.find((x) => x.id === module);
    return m && definitionOf(m) === null ? [{ module, param, value }] : [];
  }
  const instance = patch.modules.find((x) => x.id === module.slice(0, slash));
  const definition = instance && definitionOf(instance);
  const inside = definition ? patch.definitions?.[definition]?.patch : undefined;
  const inner = inside?.modules.find((x) => x.id === module.slice(slash + 1));
  return inner && inner.type !== INLET && inner.type !== OUTLET ? [{ module, param, value }] : [];
}

/**
 * Where an output of the patch comes from in the unrolled patch: itself outside sub-patches,
 * for an instance's outlet the first module output that reaches it; null when none does.
 */
export function unrolledOutput(
  patch: Patch,
  ref: { module: string; port: string },
): { module: string; port: string } | null {
  const instance = patch.modules.find((m) => m.id === ref.module);
  if (!instance) return null;
  const definition = definitionOf(instance);
  if (definition === null) return ref;
  const inside = patch.definitions?.[definition]?.patch;
  const cable = inside?.cables.find((c) => c.to.module === ref.port);
  const source = cable && inside?.modules.find((m) => m.id === cable.from.module);
  if (!cable || !source || source.type === INLET) return null;
  return { module: unrolledId(ref.module, cable.from.module), port: cable.from.port };
}
