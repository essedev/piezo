// The patch: the single contract between engine, UI, backend and LLM.
// Erasable TypeScript only: Node runs this file directly, without a build step.
import type { Catalog, ModuleSpec } from "./piezo_engine.ts";

export const PATCH_SCHEMA_VERSION = 1;

// Lowercase ASCII: the same order in every language, which the engine relies on (ranks).
export const MODULE_ID = /^[a-z][a-z0-9_-]{0,63}$/;

export interface PortRef {
  module: string;
  port: string;
}

export interface PatchModule {
  id: string;
  type: string;
  params: Record<string, number>;
}

export interface Cable {
  from: PortRef;
  to: PortRef;
}

export interface Position {
  x: number;
  y: number;
}

// What makes the sound: the engine reads only this part.
export interface PatchSound {
  modules: PatchModule[];
  cables: Cable[];
}

// Layout is kept apart from the sound: moving a module never changes what you hear.
export interface Patch extends PatchSound {
  schema_version: typeof PATCH_SCHEMA_VERSION;
  layout: { modules: Record<string, Position> };
}

export function cableKey(cable: Cable): string {
  return `${cable.from.module}.${cable.from.port}>${cable.to.module}.${cable.to.port}`;
}

export function moduleSpec(catalog: Catalog, type: string): ModuleSpec | undefined {
  return catalog.modules.find((m) => m.type === type);
}

// Every problem in the sound part, as readable sentences; empty when the patch is valid.
export function soundErrors(patch: PatchSound, catalog: Catalog): string[] {
  const errors: string[] = [];
  const specs = new Map<string, ModuleSpec>();
  for (const m of patch.modules) {
    if (!MODULE_ID.test(m.id)) errors.push(`invalid module id "${m.id}"`);
    if (specs.has(m.id)) errors.push(`duplicate module id "${m.id}"`);
    const spec = moduleSpec(catalog, m.type);
    if (!spec) {
      errors.push(`module "${m.id}" has unknown type "${m.type}"`);
      continue;
    }
    specs.set(m.id, spec);
    for (const [param, value] of Object.entries(m.params)) {
      const p = spec.params.find((s) => s.id === param);
      if (!p) errors.push(`module "${m.id}" has no parameter "${param}"`);
      else if (!Number.isFinite(value) || value < p.min || value > p.max) {
        errors.push(`parameter "${m.id}.${param}" is ${value}, outside ${p.min}..${p.max}`);
      }
    }
  }
  const seen = new Set<string>();
  for (const cable of patch.cables) {
    const key = cableKey(cable);
    if (seen.has(key)) errors.push(`duplicate cable ${key}`);
    seen.add(key);
    const src = specs.get(cable.from.module);
    const dst = specs.get(cable.to.module);
    if (!src) errors.push(`cable ${key} starts from a missing module`);
    else if (!src.outputs.some((p) => p.id === cable.from.port)) {
      errors.push(`cable ${key}: "${cable.from.module}" has no output "${cable.from.port}"`);
    }
    if (!dst) errors.push(`cable ${key} ends on a missing module`);
    else if (!dst.inputs.some((p) => p.id === cable.to.port)) {
      errors.push(`cable ${key}: "${cable.to.module}" has no input "${cable.to.port}"`);
    }
  }
  return errors;
}

// Structural check of untrusted JSON (a file, local storage), then the semantic checks.
// The returned patch carries every parameter: defaults never leak in from a later catalog.
export function parsePatch(
  data: unknown,
  catalog: Catalog,
): { ok: true; patch: Patch } | { ok: false; errors: string[] } {
  const fail = (error: string) => ({ ok: false as const, errors: [error] });
  if (!isObject(data)) return fail("the patch is not a JSON object");
  if (data.schema_version !== PATCH_SCHEMA_VERSION) {
    return fail(`unsupported schema_version ${String(data.schema_version)}`);
  }
  if (!Array.isArray(data.modules) || !Array.isArray(data.cables)) {
    return fail("modules and cables must be arrays");
  }
  const layout = isObject(data.layout) && isObject(data.layout.modules) ? data.layout.modules : {};
  const modules: PatchModule[] = [];
  for (const m of data.modules) {
    if (!isObject(m) || typeof m.id !== "string" || typeof m.type !== "string") {
      return fail("every module needs a string id and type");
    }
    const params = isObject(m.params) ? m.params : {};
    if (Object.values(params).some((v) => typeof v !== "number")) {
      return fail(`module "${m.id}" has a non-numeric parameter`);
    }
    modules.push({ id: m.id, type: m.type, params: params as Record<string, number> });
  }
  const cables: Cable[] = [];
  for (const c of data.cables) {
    if (!isObject(c) || !isPortRef(c.from) || !isPortRef(c.to)) {
      return fail("every cable needs from and to, each with module and port");
    }
    cables.push({ from: { ...c.from }, to: { ...c.to } });
  }
  const errors = soundErrors({ modules, cables }, catalog);
  if (errors.length > 0) return { ok: false, errors };

  const patch: Patch = {
    schema_version: PATCH_SCHEMA_VERSION,
    modules: modules.map((m) => withAllParams(m, catalog)),
    cables,
    layout: { modules: {} },
  };
  modules.forEach((m, i) => {
    const p = layout[m.id];
    patch.layout.modules[m.id] =
      isObject(p) && Number.isFinite(p.x) && Number.isFinite(p.y)
        ? { x: p.x as number, y: p.y as number }
        : { x: i * 260, y: 0 };
  });
  return { ok: true, patch };
}

export function withAllParams(module: PatchModule, catalog: Catalog): PatchModule {
  const spec = moduleSpec(catalog, module.type);
  const params: Record<string, number> = {};
  for (const p of spec?.params ?? []) params[p.id] = module.params[p.id] ?? p.default;
  return { ...module, params };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPortRef(value: unknown): value is PortRef {
  return isObject(value) && typeof value.module === "string" && typeof value.port === "string";
}
