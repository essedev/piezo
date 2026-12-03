// Unrolling: a patch with sub-patches becomes the modules and cables the engine knows
// (docs/features/subpatch.md #Srotolamento). Erasable TypeScript only: Node runs this file.
// Mirrors backend/app/patch/unroll.py; the shared cases in contracts/unroll keep the two aligned.
import type { Catalog, ParamSpec } from "./piezo_engine.ts";
import {
  INLET,
  MAX_AMOUNT,
  OUTLET,
  SUB_PREFIX,
  cableKey,
  innerCatalog,
  moduleSpec,
  type Cable,
  type InnerPatch,
  type Macro,
  type MacroTarget,
  type Patch,
  type PatchModule,
  type PatchSound,
} from "./patch.ts";

// Exposed knobs map in the travel of a knob: linear, or in octaves on a logarithmic one. The
// logarithm and its inverse are written with + - * / only, in the same order as in Python
// (backend/app/patch/unroll.py): those are exact in both languages, the math libraries are not,
// and the page and the backend must hand the engine the same numbers.
const LN2 = 0.6931471805599453;

function log2(value: number): number {
  let n = 0;
  let m = value;
  while (m >= 2) {
    m /= 2;
    n += 1;
  }
  while (m < 1) {
    m *= 2;
    n -= 1;
  }
  // ln(m) = 2 atanh(z), z = (m - 1) / (m + 1), at most 1/3 here.
  const z = (m - 1) / (m + 1);
  const z2 = z * z;
  let term = z;
  let sum = 0;
  for (let k = 1; k < 60; k += 2) {
    sum += term / k;
    term *= z2;
  }
  return n + (2 * sum) / LN2;
}

function exp2(x: number): number {
  const n = Math.floor(x);
  const f = (x - n) * LN2;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < 30; k++) {
    term = (term * f) / k;
    sum += term;
  }
  let scale = 1;
  for (let i = 0; i < Math.abs(n); i++) scale *= 2;
  return n >= 0 ? sum * scale : sum / scale;
}

/** A knob's value in its travel: itself, or octaves on a logarithmic knob. */
export function travel(scale: "linear" | "log", value: number): number {
  return scale === "log" ? log2(value) : value;
}

/** A point of a knob's travel as its value. */
export function fromTravel(scale: "linear" | "log", x: number): number {
  return scale === "log" ? exp2(x) : x;
}

/** Where a value of an exposed knob sits in its travel, from 0 (min) to 1 (max). */
export function macroPosition(macro: Macro, value: number): number {
  const v = Math.min(macro.max, Math.max(macro.min, value));
  const low = travel(macro.scale, macro.min);
  return (travel(macro.scale, v) - low) / (travel(macro.scale, macro.max) - low);
}

/** The value a target takes at a position of its exposed knob, on its parameter's steps. */
export function targetValue(param: ParamSpec, target: MacroTarget, position: number): number {
  const low = travel(param.scale, target.min);
  const high = travel(param.scale, target.max);
  let value = fromTravel(param.scale, low + position * (high - low));
  if (param.step > 0)
    value = param.min + Math.floor((value - param.min) / param.step + 0.5) * param.step;
  return Math.min(param.max, Math.max(param.min, value));
}

/** The share of its parameter's travel a target covers: a cable into the knob moves it by this. */
export function targetShare(param: ParamSpec, target: MacroTarget): number {
  const whole = travel(param.scale, param.max) - travel(param.scale, param.min);
  return (travel(param.scale, target.max) - travel(param.scale, target.min)) / whole;
}

// The parameter spec of a target inside a definition.
function targetParam(inside: InnerPatch, catalog: Catalog, target: MacroTarget) {
  const module = inside.modules.find((m) => m.id === target.module);
  const spec = module && moduleSpec(innerCatalog(catalog), module.type);
  return spec?.params.find((p) => p.id === target.param);
}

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

// The exposed knob of an instance by its id, with the inside of its definition.
function macroOf(patch: Patch, instance: string, id: string) {
  const module = patch.modules.find((m) => m.id === instance);
  const definition = module && definitionOf(module);
  const inside = definition ? patch.definitions?.[definition]?.patch : undefined;
  const macro = inside?.macros?.find((x) => x.id === id);
  return inside && macro ? { inside, macro } : null;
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
export function unrollPatch(patch: Patch, catalog: Catalog): Unrolled {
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
    // An exposed knob sets the parameters it moves; the others keep the definition's values.
    const set = new Map<string, number>();
    for (const macro of inside.macros ?? []) {
      const position = macroPosition(macro, m.params[macro.id] ?? macro.default);
      for (const target of macro.targets) {
        const param = targetParam(inside, catalog, target);
        if (param)
          set.set(`${target.module}.${target.param}`, targetValue(param, target, position));
      }
    }
    for (const inner of inside.modules) {
      if (inner.type === INLET || inner.type === OUTLET) continue;
      const id = unrolledId(m.id, inner.id);
      const params = { ...inner.params };
      for (const key of Object.keys(params)) {
        const value = set.get(`${inner.id}.${key}`);
        if (value !== undefined) params[key] = value;
      }
      modules.push({ id, type: inner.type, params });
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
    // A cable into an exposed knob reaches every parameter it moves, by the share it covers.
    const knob = instances.has(c.to.module) ? macroOf(patch, c.to.module, c.to.port) : null;
    if (knob && c.amount !== undefined) {
      const from: End = instances.has(c.from.module)
        ? { kind: "jack", key: `${c.from.module}<${c.from.port}` }
        : { kind: "module", module: c.from.module, port: c.from.port };
      for (const target of knob.macro.targets) {
        const param = targetParam(knob.inside, catalog, target);
        if (!param) continue;
        const to: End = {
          kind: "module",
          module: unrolledId(c.to.module, target.module),
          port: target.param,
        };
        edges.push({ from, to, amount: c.amount * targetShare(param, target), key: cableKey(c) });
      }
      continue;
    }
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
 * and an unrolled inner module ("<instance>/<module>") are the same module, an instance's
 * exposed knob is every parameter it moves; anything else is not a parameter the engine has,
 * and gives none.
 */
export function unrolledParams(
  patch: Patch,
  catalog: Catalog,
  module: string,
  param: string,
  value: number,
): { module: string; param: string; value: number }[] {
  const slash = module.indexOf("/");
  if (slash < 0) {
    const m = patch.modules.find((x) => x.id === module);
    if (!m) return [];
    if (definitionOf(m) === null) return [{ module, param, value }];
    // An exposed knob turned: each parameter it moves, at the value it maps to.
    const knob = macroOf(patch, module, param);
    if (!knob) return [];
    const position = macroPosition(knob.macro, value);
    return knob.macro.targets.flatMap((target) => {
      const spec = targetParam(knob.inside, catalog, target);
      return spec
        ? [
            {
              module: unrolledId(module, target.module),
              param: target.param,
              value: targetValue(spec, target, position),
            },
          ]
        : [];
    });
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
