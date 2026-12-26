// The patch: the single contract between engine, UI, backend and LLM.
// Erasable TypeScript only: Node runs this file directly, without a build step.
import type { Catalog, ModuleSpec, SignalKind } from "./piezo_engine.ts";

export const PATCH_SCHEMA_VERSION = 4;

// How far a cable can move a parameter: 1 is the whole travel of its knob per unit of signal.
export const MAX_AMOUNT = 1;

// Lowercase ASCII: the same order in every language, which the engine relies on (ranks).
export const MODULE_ID = /^[a-z][a-z0-9_-]{0,63}$/;

// The ids of the engine's modules once sub-patches are unrolled (unroll.ts): an instance's id, a
// slash and an inner module's id. A patch never has a slash in an id, so the two never meet.
export const UNROLLED_ID = /^[a-z][a-z0-9_-]{0,63}(\/[a-z][a-z0-9_-]{0,63})?$/;

// A sub-patch instance is a module whose type names a definition of the patch: "sub:<id>".
export const SUB_PREFIX = "sub:";
// The two kinds of module a definition uses as its jacks: an input and an output of the
// instance. The engine does not know them: unrolling removes them.
export const INLET = "inlet";
export const OUTLET = "outlet";

/** The longest name of a module, a definition's name and a frame's title. */
export const LABEL_MAX = 40;
export const DEFINITION_NAME_MAX = 60;
/** How many definitions a patch holds. */
export const MAX_DEFINITIONS = 32;

export interface PortRef {
  module: string;
  port: string;
}

export interface PatchModule {
  id: string;
  type: string;
  params: Record<string, number>;
  // The name the user gave it (since v4): on an inlet or an outlet, the name of the jack.
  label?: string;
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

// A parameter a macro moves: from min to max of the parameter as the macro goes from its min to
// its max, in the travel of the parameter's knob.
export interface MacroTarget {
  module: string;
  param: string;
  min: number;
  max: number;
}

// An exposed knob of a sub-patch (since v4): a parameter of its instances that moves one or more
// parameters inside (docs/features/subpatch.md).
export interface Macro {
  id: string;
  label: string;
  min: number;
  max: number;
  default: number;
  unit: string;
  scale: "linear" | "log";
  targets: MacroTarget[];
}

/** How many exposed knobs a definition has, and how many parameters each moves. */
export const MAX_MACROS = 16;
export const MAX_TARGETS = 16;

// The inside of a definition: a patch without a version and without definitions of its own.
export interface InnerPatch extends PatchSound {
  layout: Layout;
  // Left out when there are none.
  macros?: Macro[];
}

// A sub-patch (since v4): a group of modules that becomes one module, a copy inside the patch
// with the link to the saved patch it came from, never read to play (docs/features/subpatch.md).
export interface Definition {
  name: string;
  source_patch_id?: string;
  patch: InnerPatch;
}

// A scene (since v4): values of knobs with a name, by "<module>.<param>", recalled together
// (docs/features/scenes.md). A sub-patch's exposed knob counts as a knob of its instance.
export interface Scene {
  name: string;
  values: Record<string, number>;
}

// Where the bars of a recall come from: a clock of the patch (an unrolled id inside a sub-patch
// works too) and how many of its beats make a bar.
export interface Tempo {
  clock: string;
  beats_per_bar: number;
}

/** How many scenes a patch holds, and how many values a scene holds. */
export const MAX_SCENES = 32;
export const MAX_SCENE_VALUES = 256;

export interface Patch extends PatchSound {
  schema_version: typeof PATCH_SCHEMA_VERSION;
  layout: Layout;
  // Left out when there are none.
  definitions?: Record<string, Definition>;
  // The patch's face when it is used as a sub-patch; nothing when it plays alone.
  macros?: Macro[];
  // Left out when there are none.
  scenes?: Record<string, Scene>;
  tempo?: Tempo;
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
// voice, as it played before; cables into parameters are new in v3, so no cable changes.
// v3 -> v4 changes nothing else: sub-patches and module names are new in v4. Mirrors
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
  if (isObject(migrated) && migrated.schema_version === 3) {
    migrated = { ...migrated, schema_version: 4 };
  }
  return migrated;
}

export function moduleSpec(catalog: Catalog, type: string): ModuleSpec | undefined {
  return catalog.modules.find((m) => m.type === type);
}

// Every problem in the sound part, as readable sentences; empty when the patch is valid. The
// engine checks an unrolled patch, whose ids may hold a slash (UNROLLED_ID).
export function soundErrors(patch: PatchSound, catalog: Catalog, ids = MODULE_ID): string[] {
  const errors: string[] = [];
  const specs = new Map<string, ModuleSpec>();
  for (const m of patch.modules) {
    if (!ids.test(m.id)) errors.push(`invalid module id "${m.id}"`);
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
  const errors = graphErrors(patch, patchCatalog(catalog, patch));
  const definitions = Object.entries(patch.definitions ?? {});
  if (definitions.length > MAX_DEFINITIONS) {
    errors.push(`more than ${MAX_DEFINITIONS} definitions`);
  }
  const inner = innerCatalog(catalog);
  for (const [id, definition] of definitions) {
    errors.push(...definitionErrors(id, definition, inner));
  }
  errors.push(...macroErrors(patch, patchCatalog(catalog, patch)));
  errors.push(...sceneErrors(patch, catalog));
  return errors;
}

/** The module and parameter a scene value names: "<module>.<param>". */
export function sceneKey(key: string): { module: string; param: string } | null {
  const dot = key.indexOf(".");
  return dot > 0 ? { module: key.slice(0, dot), param: key.slice(dot + 1) } : null;
}

/** Every problem in the scenes and the tempo of a patch, as readable sentences. */
export function sceneErrors(patch: Patch, catalog: Catalog): string[] {
  const errors: string[] = [];
  const scope = patchCatalog(catalog, patch);
  const scenes = Object.entries(patch.scenes ?? {});
  if (scenes.length > MAX_SCENES) errors.push(`more than ${MAX_SCENES} scenes`);
  for (const [id, scene] of scenes) {
    if (!MODULE_ID.test(id)) errors.push(`invalid scene id "${id}"`);
    if (scene.name.trim() === "" || scene.name.length > DEFINITION_NAME_MAX) {
      errors.push(`scene "${id}" needs a name of 1 to ${DEFINITION_NAME_MAX} characters`);
    }
    const values = Object.entries(scene.values);
    if (values.length > MAX_SCENE_VALUES) {
      errors.push(`scene "${id}" holds more than ${MAX_SCENE_VALUES} values`);
    }
    for (const [key, value] of values) {
      const ref = sceneKey(key);
      const module = ref && patch.modules.find((m) => m.id === ref.module);
      const param =
        module && moduleSpec(scope, module.type)?.params.find((p) => p.id === ref.param);
      if (!param) errors.push(`scene "${id}" sets "${key}", which is not a knob of the patch`);
      else if (!Number.isFinite(value) || value < param.min || value > param.max) {
        errors.push(`scene "${id}" sets "${key}" to ${value}, outside ${param.min}..${param.max}`);
      }
    }
  }
  if (patch.tempo) {
    const { clock, beats_per_bar: beats } = patch.tempo;
    if (clockType(patch, clock) !== "clock")
      errors.push(`the tempo's clock "${clock}" is not a clock`);
    if (!Number.isInteger(beats) || beats < 1 || beats > 16) {
      errors.push("the tempo needs 1 to 16 beats in a bar");
    }
  }
  return errors;
}

// The type of a module of the patch, or of one inside a sub-patch by its unrolled id.
function clockType(patch: Patch, id: string): string | undefined {
  const slash = id.indexOf("/");
  const top = patch.modules.find((m) => m.id === (slash < 0 ? id : id.slice(0, slash)));
  if (!top || slash < 0) return top?.type;
  const definition = top.type.startsWith(SUB_PREFIX) ? top.type.slice(SUB_PREFIX.length) : "";
  return patch.definitions?.[definition]?.patch.modules.find((m) => m.id === id.slice(slash + 1))
    ?.type;
}

// A patch's modules, cables, layout and names against a catalog; the inside of a definition and
// a whole patch are checked the same way.
function graphErrors(patch: InnerPatch, catalog: Catalog): string[] {
  const errors = soundErrors(patch, catalog);
  const ids = new Set(patch.modules.map((m) => m.id));
  for (const m of patch.modules) {
    for (const p of moduleSpec(catalog, m.type)?.params ?? []) {
      if (!(p.id in m.params)) errors.push(`module "${m.id}" lacks parameter "${p.id}"`);
    }
    if (m.label !== undefined && m.label.length > LABEL_MAX) {
      errors.push(`module "${m.id}" has a name longer than ${LABEL_MAX} characters`);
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

/** Every problem in a definition, its inside included, as readable sentences. */
export function definitionErrors(id: string, definition: Definition, inner: Catalog): string[] {
  const errors: string[] = [];
  if (!MODULE_ID.test(id)) errors.push(`invalid definition id "${id}"`);
  if (definition.name.trim() === "" || definition.name.length > DEFINITION_NAME_MAX) {
    errors.push(`definition "${id}" needs a name of 1 to ${DEFINITION_NAME_MAX} characters`);
  }
  for (const m of definition.patch.modules) {
    if (m.type.startsWith(SUB_PREFIX)) {
      errors.push(`definition "${id}" holds a sub-patch ("${m.id}"): one level only`);
    }
  }
  const inside = graphErrors(definition.patch, inner).filter((e) => !e.includes(SUB_PREFIX));
  errors.push(...inside.map((e) => `in definition "${id}": ${e}`));
  errors.push(...macroErrors(definition.patch, inner).map((e) => `in definition "${id}": ${e}`));
  return errors;
}

/** Every problem in the exposed knobs of a patch or a definition's inside. */
export function macroErrors(inside: InnerPatch, inner: Catalog): string[] {
  const errors: string[] = [];
  const macros = inside.macros ?? [];
  if (macros.length > MAX_MACROS) errors.push(`more than ${MAX_MACROS} exposed knobs`);
  const jacks = new Set(inside.modules.filter((m) => m.type === INLET).map((m) => m.id));
  const seen = new Set<string>();
  for (const macro of macros) {
    const at = `exposed knob "${macro.id}"`;
    if (!MODULE_ID.test(macro.id)) errors.push(`invalid exposed knob id "${macro.id}"`);
    if (seen.has(macro.id) || jacks.has(macro.id)) errors.push(`${at} repeats an id`);
    seen.add(macro.id);
    if (macro.label.trim() === "" || macro.label.length > LABEL_MAX) {
      errors.push(`${at} needs a name of 1 to ${LABEL_MAX} characters`);
    }
    const numbers = [macro.min, macro.max, macro.default];
    if (!numbers.every(Number.isFinite) || macro.min >= macro.max) {
      errors.push(`${at} needs min below max`);
    } else if (macro.default < macro.min || macro.default > macro.max) {
      errors.push(`${at} has its default outside ${macro.min}..${macro.max}`);
    } else if (macro.scale === "log" && macro.min <= 0) {
      errors.push(`${at} is logarithmic: min must be above 0`);
    }
    if (macro.targets.length === 0 || macro.targets.length > MAX_TARGETS) {
      errors.push(`${at} moves 1 to ${MAX_TARGETS} parameters`);
    }
    for (const t of macro.targets) {
      const module = inside.modules.find((m) => m.id === t.module);
      const spec = module && moduleSpec(inner, module.type);
      const param = spec?.params.find((p) => p.id === t.param);
      if (!param) {
        errors.push(`${at} moves "${t.module}.${t.param}", which is not a parameter inside`);
      } else if (
        ![t.min, t.max].every(Number.isFinite) ||
        Math.min(t.min, t.max) < param.min ||
        Math.max(t.min, t.max) > param.max
      ) {
        errors.push(`${at} moves "${t.module}.${t.param}" outside ${param.min}..${param.max}`);
      }
    }
  }
  return errors;
}

// The specs of the jacks of a definition: not engine modules, removed by unrolling.
const INLET_SPEC: ModuleSpec = {
  type: INLET,
  label: "Ingresso",
  kind: "ingresso della sub-patch",
  jargon: "inlet",
  family: "io",
  behavior: "passive",
  columns: 0,
  display: "",
  display_size: 0,
  inputs: [],
  outputs: [{ id: "out", label: "Segnale", signal: "audio" }],
  params: [],
};
const OUTLET_SPEC: ModuleSpec = {
  ...INLET_SPEC,
  type: OUTLET,
  label: "Uscita",
  kind: "uscita della sub-patch",
  jargon: "outlet",
  inputs: [{ id: "in", label: "Segnale", signal: "audio" }],
  outputs: [],
};
// The same jacks for a catalog whose names are in English; new ids keep the Italian name.
const INLET_SPEC_EN: ModuleSpec = {
  ...INLET_SPEC,
  label: "Inlet",
  id_label: INLET_SPEC.label,
  kind: "sub-patch inlet",
  outputs: [{ id: "out", label: "Signal", signal: "audio" }],
};
const OUTLET_SPEC_EN: ModuleSpec = {
  ...OUTLET_SPEC,
  label: "Outlet",
  id_label: OUTLET_SPEC.label,
  kind: "sub-patch outlet",
  inputs: [{ id: "in", label: "Signal", signal: "audio" }],
};

const innerCatalogs = new WeakMap<Catalog, Catalog>();

/** The catalog of the inside of a definition: the engine's modules, an inlet and an outlet. */
export function innerCatalog(catalog: Catalog): Catalog {
  let inner = innerCatalogs.get(catalog);
  if (!inner) {
    const jacks =
      catalog.locale === "en" ? [INLET_SPEC_EN, OUTLET_SPEC_EN] : [INLET_SPEC, OUTLET_SPEC];
    inner = { ...catalog, modules: [...catalog.modules, ...jacks] };
    innerCatalogs.set(catalog, inner);
  }
  return inner;
}

// By patch and by catalog: the page reads the same patch with the names of its language while
// the live session reads it with the engine's.
const patchCatalogs = new WeakMap<object, WeakMap<Catalog, Catalog>>();

/**
 * The catalog of a patch: the engine's modules, inlets and outlets, and one spec for each of its
 * definitions, type "sub:<id>", whose jacks are the definition's inlets and outlets. Everything
 * that reads a module through its type reads a sub-patch instance the same way.
 */
export function patchCatalog(catalog: Catalog, patch: Pick<Patch, "definitions">): Catalog {
  let known = patchCatalogs.get(patch);
  if (!known) patchCatalogs.set(patch, (known = new WeakMap()));
  const cached = known.get(catalog);
  if (cached) return cached;
  const inner = innerCatalog(catalog);
  const definitions = Object.entries(patch.definitions ?? {});
  const result: Catalog =
    definitions.length === 0
      ? inner
      : {
          ...inner,
          modules: [
            ...inner.modules,
            ...definitions.map(([id, d]) => definitionSpec(id, d, inner)),
          ],
        };
  known.set(catalog, result);
  return result;
}

/** The spec of a definition's instances: its name, its jacks and what it does. */
export function definitionSpec(id: string, definition: Definition, inner: Catalog): ModuleSpec {
  const inside = definition.patch;
  const jack = (m: PatchModule) => m.label ?? m.id;
  const families = new Map<ModuleSpec["family"], number>();
  let live = false;
  let active = false;
  for (const m of inside.modules) {
    const spec = moduleSpec(inner, m.type);
    if (!spec || spec.family === "io") continue;
    families.set(spec.family, (families.get(spec.family) ?? 0) + 1);
    live ||= spec.behavior === "live";
    active ||= spec.behavior === "active";
  }
  if (inside.modules.some((m) => m.type === "keyboard")) live = true;
  let family: ModuleSpec["family"] = "sound";
  let most = 0;
  for (const [f, n] of families) {
    if (n > most) [family, most] = [f, n];
  }
  return {
    type: `${SUB_PREFIX}${id}`,
    label: definition.name,
    kind: "sub-patch",
    jargon: "sub-patch",
    family,
    behavior: live ? "live" : active ? "active" : "passive",
    columns: 0,
    display: "",
    display_size: 0,
    inputs: inside.modules
      .filter((m) => m.type === INLET)
      .map((m) => ({ id: m.id, label: jack(m), signal: inletSignal(inside, inner, m.id) })),
    outputs: inside.modules
      .filter((m) => m.type === OUTLET)
      .map((m) => ({ id: m.id, label: jack(m), signal: outletSignal(inside, inner, m.id) })),
    params: (inside.macros ?? []).map((macro) => ({
      id: macro.id,
      label: macro.label,
      unit: macro.unit,
      min: macro.min,
      max: macro.max,
      default: macro.default,
      step: 0,
      scale: macro.scale,
      options: [],
    })),
  };
}

// An inlet carries what its first destination expects; a cable into a parameter is control.
function inletSignal(inside: InnerPatch, inner: Catalog, inlet: string): SignalKind {
  const cable = inside.cables.find((c) => c.from.module === inlet);
  if (!cable) return "audio";
  if (cableTarget(inside, inner, cable) === "param") return "control";
  const module = inside.modules.find((m) => m.id === cable.to.module);
  const spec = module && moduleSpec(inner, module.type);
  return spec?.inputs.find((p) => p.id === cable.to.port)?.signal ?? "audio";
}

// An outlet carries what reaches it.
function outletSignal(inside: InnerPatch, inner: Catalog, outlet: string): SignalKind {
  const cable = inside.cables.find((c) => c.to.module === outlet);
  return (cable && cableSignal(inside, inner, cable)) ?? "audio";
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
  const definitions: Record<string, Definition> = {};
  if (data.definitions !== undefined) {
    if (!isObject(data.definitions)) return fail("definitions must be an object");
    for (const [id, d] of Object.entries(data.definitions)) {
      if (!isObject(d) || typeof d.name !== "string" || !isObject(d.patch)) {
        return fail(`definition "${id}" needs a name and a patch`);
      }
      if (d.source_patch_id !== undefined && typeof d.source_patch_id !== "string") {
        return fail(`definition "${id}" has a source_patch_id that is not a string`);
      }
      const inner = parseGraph(d.patch, innerCatalog(catalog));
      if (!inner.ok) {
        return { ok: false, errors: inner.errors.map((e) => `in definition "${id}": ${e}`) };
      }
      definitions[id] = { name: d.name, patch: inner.graph };
      if (typeof d.source_patch_id === "string") {
        definitions[id].source_patch_id = d.source_patch_id;
      }
    }
  }
  const graph = parseGraph(data, patchCatalog(catalog, { definitions }));
  if (!graph.ok) return graph;
  const patch: Patch = { schema_version: PATCH_SCHEMA_VERSION, ...graph.graph };
  if (Object.keys(definitions).length > 0) patch.definitions = definitions;
  if (data.scenes !== undefined) {
    if (!isObject(data.scenes)) return fail("scenes must be an object");
    const scenes: Record<string, Scene> = {};
    for (const [id, sc] of Object.entries(data.scenes)) {
      if (!isObject(sc) || typeof sc.name !== "string" || !isObject(sc.values)) {
        return fail(`scene "${id}" needs a name and values`);
      }
      if (Object.values(sc.values).some((v) => typeof v !== "number")) {
        return fail(`scene "${id}" has a value that is not a number`);
      }
      scenes[id] = { name: sc.name, values: { ...(sc.values as Record<string, number>) } };
    }
    if (Object.keys(scenes).length > 0) patch.scenes = scenes;
  }
  if (data.tempo !== undefined) {
    const t = data.tempo;
    if (!isObject(t) || typeof t.clock !== "string" || typeof t.beats_per_bar !== "number") {
      return fail("the tempo needs a clock and beats_per_bar");
    }
    patch.tempo = { clock: t.clock, beats_per_bar: t.beats_per_bar };
  }
  const errors = patchErrors(patch, catalog);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, patch };
}

// The modules, cables and layout of untrusted JSON, every parameter filled in; the whole patch
// and the inside of a definition are read the same way.
function parseGraph(
  data: Record<string, unknown>,
  catalog: Catalog,
): { ok: true; graph: InnerPatch } | { ok: false; errors: string[] } {
  const fail = (error: string) => ({ ok: false as const, errors: [error] });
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
    if (m.label !== undefined && typeof m.label !== "string") {
      return fail(`module "${m.id}" has a name that is not a string`);
    }
    const module: PatchModule = {
      id: m.id,
      type: m.type,
      params: params as Record<string, number>,
    };
    if (typeof m.label === "string") module.label = m.label;
    modules.push(module);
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

  const graph: InnerPatch = {
    modules: modules.map((m) => withAllParams(m, catalog)),
    cables,
    layout: { modules: {} },
  };
  if (data.macros !== undefined) {
    const macros = parseMacros(data.macros);
    if (!macros) return fail("macros must be a list of exposed knobs with their targets");
    if (macros.length > 0) graph.macros = macros;
  }
  if (Object.keys(frames).length > 0) graph.layout.frames = frames;
  modules.forEach((m, i) => {
    const p = layout[m.id];
    graph.layout.modules[m.id] =
      isObject(p) && Number.isFinite(p.x) && Number.isFinite(p.y)
        ? { x: p.x as number, y: p.y as number }
        : { x: i * 260, y: 0 };
  });
  return { ok: true, graph };
}

export function withAllParams(module: PatchModule, catalog: Catalog): PatchModule {
  const spec = moduleSpec(catalog, module.type);
  const params: Record<string, number> = {};
  for (const p of spec?.params ?? []) params[p.id] = module.params[p.id] ?? p.default;
  return { ...module, params };
}

// The exposed knobs of untrusted JSON, their shape only: macroErrors judges the rest.
function parseMacros(raw: unknown): Macro[] | null {
  if (!Array.isArray(raw)) return null;
  const macros: Macro[] = [];
  for (const m of raw) {
    if (
      !isObject(m) ||
      typeof m.id !== "string" ||
      typeof m.label !== "string" ||
      !["min", "max", "default"].every((k) => typeof m[k] === "number") ||
      (m.scale !== "linear" && m.scale !== "log") ||
      !Array.isArray(m.targets)
    ) {
      return null;
    }
    const targets: MacroTarget[] = [];
    for (const t of m.targets) {
      if (
        !isObject(t) ||
        typeof t.module !== "string" ||
        typeof t.param !== "string" ||
        typeof t.min !== "number" ||
        typeof t.max !== "number"
      ) {
        return null;
      }
      targets.push({ module: t.module, param: t.param, min: t.min, max: t.max });
    }
    macros.push({
      id: m.id,
      label: m.label,
      min: m.min as number,
      max: m.max as number,
      default: m.default as number,
      unit: typeof m.unit === "string" ? m.unit : "",
      scale: m.scale,
      targets,
    });
  }
  return macros;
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
