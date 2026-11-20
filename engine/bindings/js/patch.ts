// The patch: the single contract between engine, UI, backend and LLM.
// Erasable TypeScript only: Node runs this file directly, without a build step.
import type { Catalog, ModuleSpec, SignalKind } from "./piezo_engine.ts";

export const PATCH_SCHEMA_VERSION = 3;

// How far a cable can move a parameter: 1 is the whole travel of its knob per unit of signal.
export const MAX_AMOUNT = 1;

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

// A cable ends on an input, or on a parameter (since v3): then amount says how far the signal
// moves the knob, in knob travel per unit of signal, from -MAX_AMOUNT to MAX_AMOUNT.
export interface Cable {
  from: PortRef;
  to: PortRef;
  amount?: number;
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

// A named area of the canvas that groups modules, drawn behind them; dragging it carries the
// modules inside. Only layout: it never changes the sound.
export interface Frame {
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest side of a frame, in canvas px. */
export const FRAME_MIN = 160;
/** The longest title of a frame. */
export const FRAME_TITLE_MAX = 60;

// Layout is kept apart from the sound: moving a module never changes what you hear. A cable's
// color is not stored: it is the signal kind of the output it starts from (since v2). Frames
// are left out when there are none.
export interface Layout {
  modules: Record<string, Position>;
  frames?: Record<string, Frame>;
}

export interface Patch extends PatchSound {
  schema_version: typeof PATCH_SCHEMA_VERSION;
  layout: Layout;
}

export function cableKey(cable: Cable): string {
  return `${cable.from.module}.${cable.from.port}>${cable.to.module}.${cable.to.port}`;
}

// The signal kind a cable carries: the one its source output declares. Undefined when the
// source is missing from the patch or the catalog.
export function cableSignal(
  patch: Pick<Patch, "modules">,
  catalog: Catalog,
  cable: Cable,
): SignalKind | undefined {
  const module = patch.modules.find((m) => m.id === cable.from.module);
  const spec = module && moduleSpec(catalog, module.type);
  return spec?.outputs.find((p) => p.id === cable.from.port)?.signal;
}

// Whether a cable ends on a parameter of its destination rather than on an input; undefined
// when the destination is missing from the patch or the catalog.
export function cableTarget(
  patch: Pick<Patch, "modules">,
  catalog: Catalog,
  cable: Cable,
): "input" | "param" | undefined {
  const module = patch.modules.find((m) => m.id === cable.to.module);
  const spec = module && moduleSpec(catalog, module.type);
  if (spec?.inputs.some((p) => p.id === cable.to.port)) return "input";
  if (spec?.params.some((p) => p.id === cable.to.port)) return "param";
  return undefined;
}

// Brings an older patch up to the current schema, as plain JSON; anything else comes back as it
// is, for parsePatch to judge. v1 -> v2 drops layout.cables: cable colors were a user choice in
// v1 and are now derived from the signal. v2 -> v3 gives the keyboard its Voices knob at one
// voice, as it played before; cables into parameters are new in v3, so no cable changes. Mirrors
// migrate_patch in the backend; the shared cases in contracts/migrations keep the two aligned.
export function migratePatch(data: unknown): unknown {
  let migrated = data;
  if (isObject(migrated) && migrated.schema_version === 1) {
    const v2: Record<string, unknown> = { ...migrated, schema_version: 2 };
    if (isObject(migrated.layout)) {
      const { cables: _colors, ...layout } = migrated.layout;
      v2.layout = layout;
    }
    migrated = v2;
  }
  if (isObject(migrated) && migrated.schema_version === 2) {
    const v3: Record<string, unknown> = { ...migrated, schema_version: 3 };
    if (Array.isArray(migrated.modules)) {
      v3.modules = migrated.modules.map((m: unknown) =>
        isObject(m) && m.type === "keyboard" && isObject(m.params) && !("voices" in m.params)
          ? { ...m, params: { ...m.params, voices: 1 } }
          : m,
      );
    }
    migrated = v3;
  }
  return migrated;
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
    if (!dst) {
      errors.push(`cable ${key} ends on a missing module`);
    } else if (dst.inputs.some((p) => p.id === cable.to.port)) {
      if (cable.amount !== undefined) errors.push(`cable ${key} into an input has an amount`);
    } else if (dst.params.some((p) => p.id === cable.to.port)) {
      const amount = cable.amount;
      if (amount === undefined) errors.push(`cable ${key} into a parameter lacks its amount`);
      else if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) {
        errors.push(`cable ${key} has amount ${amount}, outside -${MAX_AMOUNT}..${MAX_AMOUNT}`);
      }
    } else {
      errors.push(`cable ${key}: "${cable.to.module}" has no input "${cable.to.port}"`);
    }
  }
  return errors;
}

// Every problem in a whole patch: the sound, plus what parsePatch guarantees (every parameter,
// a position for each module, nothing else in the layout). Mirrors
// patch_errors in the backend; the shared cases in contracts/ keep the two aligned.
export function patchErrors(patch: Patch, catalog: Catalog): string[] {
  const errors = soundErrors(patch, catalog);
  const ids = new Set(patch.modules.map((m) => m.id));
  for (const m of patch.modules) {
    for (const p of moduleSpec(catalog, m.type)?.params ?? []) {
      if (!(p.id in m.params)) errors.push(`module "${m.id}" lacks parameter "${p.id}"`);
    }
    const position = patch.layout.modules[m.id];
    if (!position) errors.push(`module "${m.id}" has no position`);
    else if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
      errors.push(`module "${m.id}" has an invalid position`);
    }
  }
  for (const id of Object.keys(patch.layout.modules)) {
    if (!ids.has(id)) errors.push(`position of missing module "${id}"`);
  }
  for (const [id, frame] of Object.entries(patch.layout.frames ?? {})) {
    errors.push(...frameErrors(id, frame));
  }
  return errors;
}

/** Every problem in a frame, as readable sentences; empty when it is valid. */
export function frameErrors(id: string, frame: Frame): string[] {
  const errors: string[] = [];
  if (!MODULE_ID.test(id)) errors.push(`invalid frame id "${id}"`);
  if (frame.title.length > FRAME_TITLE_MAX) {
    errors.push(`frame "${id}" has a title longer than ${FRAME_TITLE_MAX} characters`);
  }
  const numbers = [frame.x, frame.y, frame.width, frame.height];
  if (!numbers.every(Number.isFinite)) errors.push(`frame "${id}" has an invalid box`);
  else if (frame.width < FRAME_MIN || frame.height < FRAME_MIN) {
    errors.push(`frame "${id}" is smaller than ${FRAME_MIN} px`);
  }
  return errors;
}

// Structural check of untrusted JSON (a file, local storage, a saved patch), after bringing an
// older schema up to date, then the semantic checks. The returned patch carries every
// parameter: defaults never leak in from a later catalog.
export function parsePatch(
  raw: unknown,
  catalog: Catalog,
): { ok: true; patch: Patch } | { ok: false; errors: string[] } {
  const fail = (error: string) => ({ ok: false as const, errors: [error] });
  const data = migratePatch(raw);
  if (!isObject(data)) return fail("the patch is not a JSON object");
  if (data.schema_version !== PATCH_SCHEMA_VERSION) {
    return fail(`unsupported schema_version ${String(data.schema_version)}`);
  }
  if (!Array.isArray(data.modules) || !Array.isArray(data.cables)) {
    return fail("modules and cables must be arrays");
  }
  const layoutData = isObject(data.layout) ? data.layout : {};
  const layout = isObject(layoutData.modules) ? layoutData.modules : {};
  const modules: PatchModule[] = [];
  for (const m of data.modules) {
    if (!isObject(m) || typeof m.id !== "string" || typeof m.type !== "string") {
      return fail("every module needs a string id and type");
    }
    const params = isObject(m.params) ? m.params : {};
    if (Object.values(params).some((v) => typeof v !== "number")) {
      return fail(`module "${m.id}" has a non-numeric parameter`);
    }
    modules.push({
      id: m.id,
      type: m.type,
      params: params as Record<string, number>,
    });
  }
  const cables: Cable[] = [];
  for (const c of data.cables) {
    if (!isObject(c) || !isPortRef(c.from) || !isPortRef(c.to)) {
      return fail("every cable needs from and to, each with module and port");
    }
    if (c.amount !== undefined && typeof c.amount !== "number") {
      return fail("a cable amount must be a number");
    }
    const cable: Cable = { from: { ...c.from }, to: { ...c.to } };
    if (c.amount !== undefined) cable.amount = c.amount;
    cables.push(cable);
  }
  const errors = soundErrors({ modules, cables }, catalog);
  if (errors.length > 0) return { ok: false, errors };

  const frames: Record<string, Frame> = {};
  for (const [id, f] of Object.entries(isObject(layoutData.frames) ? layoutData.frames : {})) {
    if (!isFrame(f)) return fail(`frame "${id}" needs a title, x, y, width and height`);
    frames[id] = { title: f.title, x: f.x, y: f.y, width: f.width, height: f.height };
    const problems = frameErrors(id, frames[id]);
    if (problems.length > 0) return { ok: false, errors: problems };
  }

  const patch: Patch = {
    schema_version: PATCH_SCHEMA_VERSION,
    modules: modules.map((m) => withAllParams(m, catalog)),
    cables,
    layout: { modules: {} },
  };
  if (Object.keys(frames).length > 0) patch.layout.frames = frames;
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

function isFrame(value: unknown): value is Frame {
  return (
    isObject(value) &&
    typeof value.title === "string" &&
    ["x", "y", "width", "height"].every((k) => typeof value[k] === "number")
  );
}

function isPortRef(value: unknown): value is PortRef {
  return isObject(value) && typeof value.module === "string" && typeof value.port === "string";
}
