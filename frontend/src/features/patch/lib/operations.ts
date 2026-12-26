// Every change to a patch is an operation: plain data with an inverse. The canvas and the
// MCP tools (M3) produce the same operations, so undo, history and sync work for both. Since
// v4 most operations take `definition`: they then apply inside that sub-patch definition
// (docs/features/subpatch.md #Operations).
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import {
  LABEL_MAX,
  MAX_AMOUNT,
  MODULE_ID,
  SUB_PREFIX,
  cableKey,
  definitionErrors,
  frameErrors,
  innerCatalog,
  macroErrors,
  moduleSpec,
  patchCatalog,
  patchErrors,
  sceneErrors,
  sceneKey,
  withAllParams,
  type Cable,
  type Definition,
  type Frame,
  type InnerPatch,
  type Macro,
  type Patch,
  type PatchModule,
  type Scene,
  type Tempo,
  type PortRef,
  type Position,
} from "@engine/patch";
import { unrollPatch } from "@engine/unroll";

export type Actor = "user" | "llm";

// Where an operation applies: the patch, or the inside of one of its definitions.
interface Scoped {
  definition?: string;
}

export type Operation =
  | ({
      op: "add_module";
      id: string;
      type: string;
      position: Position;
      params?: Record<string, number>;
      label?: string; // the module's name, to restore it on undo
      index?: number; // position in the module list, to restore it on undo
    } & Scoped)
  | ({ op: "remove_module"; id: string } & Scoped)
  | ({ op: "move_module"; id: string; position: Position } & Scoped)
  // amount only for a cable into a parameter, where it is required
  | ({ op: "connect"; from: PortRef; to: PortRef; amount?: number; index?: number } & Scoped)
  | ({ op: "disconnect"; from: PortRef; to: PortRef } & Scoped)
  | ({ op: "set_amount"; from: PortRef; to: PortRef; amount: number } & Scoped)
  | ({ op: "set_param"; module: string; param: string; value: number } & Scoped)
  // Creates a frame, or moves, resizes or renames one: the whole frame each time
  | ({ op: "set_frame"; id: string; frame: Frame } & Scoped)
  | ({ op: "remove_frame"; id: string } & Scoped)
  // A module's name; "" takes it away
  | ({ op: "set_label"; module: string; label: string } & Scoped)
  // Creates an exposed knob, or replaces the one with its id; index restores its place on undo
  | ({ op: "set_macro"; macro: Macro; index?: number } & Scoped)
  | ({ op: "remove_macro"; id: string } & Scoped)
  // Creates a sub-patch definition, or replaces one: the whole definition each time
  | { op: "set_definition"; id: string; definition: Definition }
  | { op: "remove_definition"; id: string }
  // Creates a scene, or replaces one: the whole scene each time
  | { op: "set_scene"; id: string; scene: Scene }
  | { op: "remove_scene"; id: string }
  // Sets every knob of a scene; morph_s tells who plays it how long to glide there
  | { op: "recall_scene"; id: string; morph_s?: number }
  // The clock that gives the bar of a recall; without tempo there is none
  | { op: "set_tempo"; tempo?: Tempo }
  | { op: "replace_patch"; patch: Patch };

// The operations that change a graph: the patch's own, or a definition's inside.
type GraphOperation = Extract<
  Operation,
  {
    op:
      | "add_module"
      | "remove_module"
      | "move_module"
      | "connect"
      | "disconnect"
      | "set_amount"
      | "set_param"
      | "set_frame"
      | "remove_frame"
      | "set_label"
      | "set_macro"
      | "remove_macro";
  }
>;

export class OperationError extends Error {}

export interface Applied {
  patch: Patch;
  inverse: Operation[];
}

// Applies the operations in order, all or nothing: on error the original patch is untouched.
export function applyOperations(patch: Patch, ops: Operation[], catalog: Catalog): Applied {
  let current = patch;
  const inverse: Operation[] = [];
  for (const op of ops) {
    const applied = applyOperation(current, op, catalog);
    current = applied.patch;
    inverse.unshift(...applied.inverse);
  }
  return { patch: current, inverse };
}

export function applyOperation(patch: Patch, op: Operation, catalog: Catalog): Applied {
  const applied = withScenesInLine(applyOne(patch, op, catalog), catalog);
  if (applied.patch.definitions) {
    const errors = unrollPatch(applied.patch, catalog).errors;
    if (errors.length > 0) {
      throw new OperationError(
        say(
          `the patch cannot be played: ${errors.join("; ")}`,
          `la patch non si può suonare: ${errors.join("; ")}`,
        ),
      );
    }
  }
  return applied;
}

function applyOne(patch: Patch, op: Operation, catalog: Catalog): Applied {
  switch (op.op) {
    case "replace_patch": {
      const errors = patchErrors(op.patch, catalog);
      if (errors.length > 0)
        throw new OperationError(
          say(`invalid patch: ${errors.join("; ")}`, `patch non valida: ${errors.join("; ")}`),
        );
      return { patch: op.patch, inverse: [{ op: "replace_patch", patch }] };
    }
    case "set_definition": {
      const inner = innerCatalog(catalog);
      const errors = definitionErrors(op.id, op.definition, inner);
      if (errors.length > 0) {
        throw new OperationError(
          say(
            `invalid definition: ${errors.join("; ")}`,
            `definizione non valida: ${errors.join("; ")}`,
          ),
        );
      }
      const before = patch.definitions?.[op.id];
      const changed = withDefinitions(patch, { ...patch.definitions, [op.id]: op.definition });
      const undo: Operation = before
        ? { op: "set_definition", id: op.id, definition: before }
        : { op: "remove_definition", id: op.id };
      return realigned(changed, op.id, catalog, [undo]);
    }
    case "set_scene": {
      const scene: Scene = { name: op.scene.name, values: { ...op.scene.values } };
      const next: Patch = { ...patch, scenes: { ...patch.scenes, [op.id]: scene } };
      const errors = sceneErrors(
        { ...next, scenes: { [op.id]: scene }, tempo: undefined },
        catalog,
      );
      if (errors.length > 0)
        throw new OperationError(
          say(`invalid scene: ${errors.join("; ")}`, `scena non valida: ${errors.join("; ")}`),
        );
      const before = patch.scenes?.[op.id];
      return {
        patch: next,
        inverse: [
          before
            ? { op: "set_scene", id: op.id, scene: before }
            : { op: "remove_scene", id: op.id },
        ],
      };
    }
    case "remove_scene": {
      const before = patch.scenes?.[op.id];
      if (!before)
        throw new OperationError(
          say(`there is no scene "${op.id}"`, `la scena "${op.id}" non esiste`),
        );
      const { [op.id]: _removed, ...scenes } = patch.scenes ?? {};
      const { scenes: _old, ...rest } = patch;
      return {
        patch: Object.keys(scenes).length > 0 ? { ...rest, scenes } : rest,
        inverse: [{ op: "set_scene", id: op.id, scene: before }],
      };
    }
    case "recall_scene": {
      const scene = patch.scenes?.[op.id];
      if (!scene)
        throw new OperationError(
          say(`there is no scene "${op.id}"`, `la scena "${op.id}" non esiste`),
        );
      const morph = op.morph_s ?? 0;
      if (!Number.isFinite(morph) || morph < 0 || morph > MAX_MORPH_S) {
        throw new OperationError(
          say(
            `the glide goes from 0 to ${MAX_MORPH_S} seconds`,
            `lo scivolamento va da 0 a ${MAX_MORPH_S} secondi`,
          ),
        );
      }
      const inverse: Operation[] = [];
      const modules = patch.modules.map((m) => {
        const set = Object.entries(scene.values).filter(([k]) => sceneKey(k)?.module === m.id);
        if (set.length === 0) return m;
        const params = { ...m.params };
        for (const [key, value] of set) {
          const param = sceneKey(key)!.param;
          if (params[param] !== value) {
            inverse.push({ op: "set_param", module: m.id, param, value: params[param] });
          }
          params[param] = value;
        }
        return { ...m, params };
      });
      return { patch: { ...patch, modules }, inverse };
    }
    case "set_tempo": {
      const { tempo: before, ...rest } = patch;
      const next: Patch = op.tempo ? { ...rest, tempo: { ...op.tempo } } : rest;
      if (op.tempo) {
        const errors = sceneErrors({ ...next, scenes: undefined }, catalog);
        if (errors.length > 0)
          throw new OperationError(
            say(`invalid tempo: ${errors.join("; ")}`, `tempo non valido: ${errors.join("; ")}`),
          );
      }
      return {
        patch: next,
        inverse: [before ? { op: "set_tempo", tempo: before } : { op: "set_tempo" }],
      };
    }
    case "remove_definition": {
      const before = patch.definitions?.[op.id];
      if (!before)
        throw new OperationError(
          say(`there is no definition "${op.id}"`, `la definizione "${op.id}" non esiste`),
        );
      const user = patch.modules.find((m) => m.type === `${SUB_PREFIX}${op.id}`);
      if (user) {
        throw new OperationError(
          say(
            `the definition "${op.id}" is used by "${user.id}"`,
            `la definizione "${op.id}" è usata da "${user.id}"`,
          ),
        );
      }
      const { [op.id]: _removed, ...rest } = patch.definitions ?? {};
      return {
        patch: withDefinitions(patch, rest),
        inverse: [{ op: "set_definition", id: op.id, definition: before }],
      };
    }
    default: {
      if (op.definition === undefined) {
        const changed = applyToGraph(patch, op, patchCatalog(catalog, patch));
        return { patch: { ...patch, ...changed.graph }, inverse: changed.inverse };
      }
      const id = op.definition;
      const definition = patch.definitions?.[id];
      if (!definition)
        throw new OperationError(
          say(`there is no definition "${id}"`, `la definizione "${id}" non esiste`),
        );
      const { definition: _scope, ...inside } = op;
      const changed = applyToGraph(definition.patch, inside, innerCatalog(catalog));
      const patched = withDefinitions(patch, {
        ...patch.definitions,
        [id]: { ...definition, patch: changed.graph },
      });
      const inverse = changed.inverse.map((o) => ({ ...o, definition: id }) as Operation);
      return realigned(patched, id, catalog, inverse);
    }
  }
}

/** The longest glide of a recalled scene, in seconds. */
export const MAX_MORPH_S = 60;

// Scenes keep only values of knobs the patch still has, and the tempo a clock that is still
// there: a module removed takes its values with it, in the same step. The inverse puts the
// scenes and the tempo back after the module.
function withScenesInLine(applied: Applied, catalog: Catalog): Applied {
  const { patch } = applied;
  if (!patch.scenes && !patch.tempo) return applied;
  const scope = patchCatalog(catalog, patch);
  const knows = (key: string) => {
    const ref = sceneKey(key);
    const module = ref && patch.modules.find((m) => m.id === ref.module);
    return Boolean(
      module && moduleSpec(scope, module.type)?.params.some((p) => p.id === ref?.param),
    );
  };
  const inverse: Operation[] = [];
  const scenes: Record<string, Scene> = {};
  for (const [id, scene] of Object.entries(patch.scenes ?? {})) {
    const values = Object.fromEntries(Object.entries(scene.values).filter(([k]) => knows(k)));
    if (Object.keys(values).length !== Object.keys(scene.values).length) {
      inverse.push({ op: "set_scene", id, scene });
    }
    scenes[id] = { ...scene, values };
  }
  let tempo = patch.tempo;
  if (tempo && sceneErrors({ ...patch, scenes: undefined }, catalog).length > 0) {
    inverse.push({ op: "set_tempo", tempo });
    tempo = undefined;
  }
  if (inverse.length === 0) return applied;
  const { scenes: _s, tempo: _t, ...rest } = patch;
  const next: Patch = { ...rest };
  if (patch.scenes) next.scenes = scenes;
  if (tempo) next.tempo = tempo;
  return { patch: next, inverse: [...applied.inverse, ...inverse] };
}

// After the face of a definition changed (a jack gone): the cables of its instances that end on
// a jack no longer there are unplugged, in the same operation. The inverse puts the definition
// back first, then the cables, so undoing gives back the patch as it was.
function realigned(patch: Patch, id: string, catalog: Catalog, inverse: Operation[]): Applied {
  const spec = moduleSpec(patchCatalog(catalog, patch), `${SUB_PREFIX}${id}`);
  const instances = new Set(
    patch.modules.filter((m) => m.type === `${SUB_PREFIX}${id}`).map((m) => m.id),
  );
  if (!spec || instances.size === 0) return { patch, inverse };
  // The instances' values follow the exposed knobs: new ones at their default, gone ones away,
  // the others kept inside their range. Undo sets back the values that changed.
  const restore: Operation[] = [];
  const modules = patch.modules.map((m) => {
    if (!instances.has(m.id)) return m;
    const params: Record<string, number> = {};
    for (const p of spec.params) {
      params[p.id] = Math.min(p.max, Math.max(p.min, m.params[p.id] ?? p.default));
    }
    for (const [param, value] of Object.entries(m.params)) {
      if (params[param] !== value) restore.push({ op: "set_param", module: m.id, param, value });
    }
    return { ...m, params };
  });
  patch = { ...patch, modules };
  inverse = [...inverse, ...restore];
  const fits = (c: Cable) =>
    (!instances.has(c.from.module) || spec.outputs.some((p) => p.id === c.from.port)) &&
    (!instances.has(c.to.module) ||
      spec.inputs.some((p) => p.id === c.to.port) ||
      spec.params.some((p) => p.id === c.to.port));
  const reconnect: Operation[] = [];
  patch.cables.forEach((c, i) => {
    if (!fits(c)) reconnect.push(connectOp(c, i));
  });
  if (reconnect.length === 0) return { patch, inverse };
  return {
    patch: { ...patch, cables: patch.cables.filter(fits) },
    inverse: [...inverse, ...reconnect],
  };
}

// The patch with these definitions; the key goes away with the last one.
function withDefinitions(patch: Patch, definitions: Record<string, Definition>): Patch {
  const { definitions: _old, ...rest } = patch;
  return Object.keys(definitions).length > 0 ? { ...rest, definitions } : rest;
}

// One operation on a graph (the patch's own modules, cables and layout, or a definition's
// inside), with the catalog that names its modules.
function applyToGraph(
  patch: InnerPatch,
  op: GraphOperation,
  catalog: Catalog,
): { graph: InnerPatch; inverse: Operation[] } {
  const result = applyGraphOperation(patch, op, catalog);
  return { graph: result.patch, inverse: result.inverse };
}

function applyGraphOperation(
  patch: InnerPatch,
  op: GraphOperation,
  catalog: Catalog,
): { patch: InnerPatch; inverse: Operation[] } {
  switch (op.op) {
    case "add_module": {
      if (!MODULE_ID.test(op.id))
        throw new OperationError(
          say(`invalid module id: "${op.id}"`, `id di modulo non valido: "${op.id}"`),
        );
      if (findModule(patch, op.id))
        throw new OperationError(
          say(`there is already a module "${op.id}"`, `il modulo "${op.id}" esiste già`),
        );
      if (!moduleSpec(catalog, op.type)) {
        throw new OperationError(
          say(`unknown module type: "${op.type}"`, `tipo di modulo sconosciuto: "${op.type}"`),
        );
      }
      const module: PatchModule = withAllParams({ id: op.id, type: op.type, params: {} }, catalog);
      if (op.label) module.label = checkLabel(op.label);
      for (const [param, value] of Object.entries(op.params ?? {})) {
        checkParam(catalog, module.type, op.id, param, value);
        module.params[param] = value;
      }
      const modules = [...patch.modules];
      modules.splice(op.index ?? modules.length, 0, module);
      return {
        patch: {
          ...patch,
          modules,
          layout: {
            ...patch.layout,
            modules: { ...patch.layout.modules, [op.id]: { ...op.position } },
          },
        },
        inverse: [{ op: "remove_module", id: op.id }],
      };
    }
    case "remove_module": {
      const index = patch.modules.findIndex((m) => m.id === op.id);
      if (index < 0)
        throw new OperationError(
          say(`there is no module "${op.id}"`, `il modulo "${op.id}" non esiste`),
        );
      const knob = patch.macros?.find((k) => k.targets.some((t) => t.module === op.id));
      if (knob) {
        throw new OperationError(
          say(
            `"${op.id}" is moved by the exposed knob "${knob.id}": remove the knob first`,
            `"${op.id}" è mosso dalla manopola esposta "${knob.id}": togli prima la manopola`,
          ),
        );
      }
      const module = patch.modules[index];
      const touches = (c: Cable) => c.from.module === op.id || c.to.module === op.id;
      const reconnect: Operation[] = [];
      patch.cables.forEach((c, i) => {
        if (touches(c)) reconnect.push(connectOp(c, i));
      });
      const { [op.id]: position, ...positions } = patch.layout.modules;
      return {
        patch: {
          ...patch,
          modules: patch.modules.filter((m) => m.id !== op.id),
          cables: patch.cables.filter((c) => !touches(c)),
          layout: { ...patch.layout, modules: positions },
        },
        inverse: [
          {
            op: "add_module",
            id: module.id,
            type: module.type,
            params: { ...module.params },
            ...(module.label ? { label: module.label } : {}),
            position: { ...position },
            index,
          },
          ...reconnect,
        ],
      };
    }
    case "move_module": {
      const before = patch.layout.modules[op.id];
      if (!before || !findModule(patch, op.id)) {
        throw new OperationError(
          say(`there is no module "${op.id}"`, `il modulo "${op.id}" non esiste`),
        );
      }
      if (!Number.isFinite(op.position.x) || !Number.isFinite(op.position.y)) {
        throw new OperationError(say("invalid position", "posizione non valida"));
      }
      return {
        patch: {
          ...patch,
          layout: {
            ...patch.layout,
            modules: { ...patch.layout.modules, [op.id]: { ...op.position } },
          },
        },
        inverse: [{ op: "move_module", id: op.id, position: { ...before } }],
      };
    }
    case "connect": {
      const cable: Cable = { from: { ...op.from }, to: { ...op.to } };
      checkPort(patch, catalog, cable.from, "outputs");
      const key = cableKey(cable);
      if (checkPort(patch, catalog, cable.to, "inputs") === "param") {
        if (op.amount === undefined) {
          throw new OperationError(
            say(
              `the cable ${key} goes into a parameter: it needs a depth`,
              `il cavo ${key} va in un parametro: serve la profondità`,
            ),
          );
        }
        cable.amount = checkAmount(op.amount);
      } else if (op.amount !== undefined) {
        throw new OperationError(
          say(
            `the cable ${key} goes into an input: it has no depth`,
            `il cavo ${key} va in un ingresso: non ha profondità`,
          ),
        );
      }
      if (patch.cables.some((c) => cableKey(c) === key)) {
        throw new OperationError(
          say(`there is already a cable ${key}`, `il cavo ${key} esiste già`),
        );
      }
      const cables = [...patch.cables];
      cables.splice(op.index ?? cables.length, 0, cable);
      return {
        patch: { ...patch, cables },
        inverse: [{ op: "disconnect", from: cable.from, to: cable.to }],
      };
    }
    case "disconnect": {
      const key = cableKey(op);
      const index = patch.cables.findIndex((c) => cableKey(c) === key);
      if (index < 0)
        throw new OperationError(say(`there is no cable ${key}`, `il cavo ${key} non esiste`));
      return {
        patch: { ...patch, cables: patch.cables.filter((_, i) => i !== index) },
        inverse: [connectOp(patch.cables[index], index)],
      };
    }
    case "set_amount": {
      const key = cableKey(op);
      const index = patch.cables.findIndex((c) => cableKey(c) === key);
      if (index < 0)
        throw new OperationError(say(`there is no cable ${key}`, `il cavo ${key} non esiste`));
      const before = patch.cables[index].amount;
      if (before === undefined) {
        throw new OperationError(
          say(
            `the cable ${key} goes into an input: it has no depth`,
            `il cavo ${key} va in un ingresso: non ha profondità`,
          ),
        );
      }
      const amount = checkAmount(op.amount);
      return {
        patch: {
          ...patch,
          cables: patch.cables.map((c, i) => (i === index ? { ...c, amount } : c)),
        },
        inverse: [{ op: "set_amount", from: op.from, to: op.to, amount: before }],
      };
    }
    case "set_param": {
      const module = findModule(patch, op.module);
      if (!module)
        throw new OperationError(
          say(`there is no module "${op.module}"`, `il modulo "${op.module}" non esiste`),
        );
      checkParam(catalog, module.type, module.id, op.param, op.value);
      const before = module.params[op.param];
      return {
        patch: {
          ...patch,
          modules: patch.modules.map((m) =>
            m.id === op.module ? { ...m, params: { ...m.params, [op.param]: op.value } } : m,
          ),
        },
        inverse: [{ op: "set_param", module: op.module, param: op.param, value: before }],
      };
    }
    case "set_frame": {
      const frame = { ...op.frame };
      const errors = frameErrors(op.id, frame);
      if (errors.length > 0)
        throw new OperationError(
          say(`invalid frame: ${errors.join("; ")}`, `cornice non valida: ${errors.join("; ")}`),
        );
      const before = patch.layout.frames?.[op.id];
      return {
        patch: withFrames(patch, { ...patch.layout.frames, [op.id]: frame }),
        inverse: [
          before
            ? { op: "set_frame", id: op.id, frame: { ...before } }
            : { op: "remove_frame", id: op.id },
        ],
      };
    }
    case "remove_frame": {
      const before = patch.layout.frames?.[op.id];
      if (!before)
        throw new OperationError(
          say(`there is no frame "${op.id}"`, `la cornice "${op.id}" non esiste`),
        );
      const { [op.id]: _removed, ...frames } = patch.layout.frames ?? {};
      return {
        patch: withFrames(patch, frames),
        inverse: [{ op: "set_frame", id: op.id, frame: { ...before } }],
      };
    }
    case "set_label": {
      const module = findModule(patch, op.module);
      if (!module)
        throw new OperationError(
          say(`there is no module "${op.module}"`, `il modulo "${op.module}" non esiste`),
        );
      const label = op.label === "" ? "" : checkLabel(op.label);
      const { label: before, ...rest } = module;
      const named: PatchModule = label ? { ...rest, label } : rest;
      return {
        patch: { ...patch, modules: patch.modules.map((m) => (m.id === op.module ? named : m)) },
        inverse: [{ op: "set_label", module: op.module, label: before ?? "" }],
      };
    }
    case "set_macro": {
      const macros = [...(patch.macros ?? [])];
      const at = macros.findIndex((m) => m.id === op.macro.id);
      const before = at >= 0 ? macros[at] : undefined;
      if (at >= 0) macros[at] = op.macro;
      else macros.splice(op.index ?? macros.length, 0, op.macro);
      const graph = { ...patch, macros };
      const errors = macroErrors(graph, catalog);
      if (errors.length > 0) {
        throw new OperationError(
          say(
            `invalid exposed knob: ${errors.join("; ")}`,
            `manopola esposta non valida: ${errors.join("; ")}`,
          ),
        );
      }
      return {
        patch: graph,
        inverse: [
          before ? { op: "set_macro", macro: before } : { op: "remove_macro", id: op.macro.id },
        ],
      };
    }
    case "remove_macro": {
      const macros = patch.macros ?? [];
      const index = macros.findIndex((m) => m.id === op.id);
      if (index < 0)
        throw new OperationError(
          say(`there is no exposed knob "${op.id}"`, `la manopola esposta "${op.id}" non esiste`),
        );
      const rest = macros.filter((m) => m.id !== op.id);
      const { macros: _old, ...graph } = patch;
      return {
        patch: rest.length > 0 ? { ...graph, macros: rest } : graph,
        inverse: [{ op: "set_macro", macro: macros[index], index }],
      };
    }
  }
}

// The first free id named after the module's character, always numbered: "cristallo-1",
// "cristallo-2"... It never repeats the technical kind and tells which instance it is. The
// name is the engine's own (Italian) in every language of the page: the backend derives the same. Lowercase ASCII, as the engine's ranks need.
export function freeModuleId(
  patch: Pick<Patch, "modules" | "definitions">,
  catalog: Catalog,
  type: string,
): string {
  const spec = moduleSpec(patchCatalog(catalog, patch), type);
  const label = spec?.id_label ?? spec?.label ?? type;
  const base =
    label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "modulo";
  for (let n = 1; ; n++) {
    const id = `${base}-${n}`;
    if (!findModule(patch, id)) return id;
  }
}

// The patch with these frames; the key goes away with the last one, as a patch without frames
// has none.
function withFrames<P extends InnerPatch>(patch: P, frames: Record<string, Frame>): P {
  const { frames: _old, ...layout } = patch.layout;
  return {
    ...patch,
    layout: Object.keys(frames).length > 0 ? { ...layout, frames } : layout,
  };
}

// The operation that puts a cable back where it was, with its amount if it has one.
function connectOp(cable: Cable, index: number): Operation {
  const op: Operation = { op: "connect", from: cable.from, to: cable.to, index };
  if (cable.amount !== undefined) op.amount = cable.amount;
  return op;
}

function checkAmount(amount: number): number {
  if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) {
    throw new OperationError(
      say(
        `depth ${amount} is outside -${MAX_AMOUNT}..${MAX_AMOUNT}`,
        `profondità ${amount} fuori dall'intervallo -${MAX_AMOUNT}..${MAX_AMOUNT}`,
      ),
    );
  }
  return amount;
}

function findModule(patch: Pick<InnerPatch, "modules">, id: string) {
  return patch.modules.find((m) => m.id === id);
}

// Where a cable end lands: a port, or a parameter for the input side (patch v3).
function checkPort(
  patch: InnerPatch,
  catalog: Catalog,
  ref: PortRef,
  side: "inputs" | "outputs",
): "port" | "param" {
  const module = findModule(patch, ref.module);
  if (!module)
    throw new OperationError(
      say(`there is no module "${ref.module}"`, `il modulo "${ref.module}" non esiste`),
    );
  const spec = moduleSpec(catalog, module.type);
  if (spec?.[side].some((p) => p.id === ref.port)) return "port";
  if (side === "inputs" && spec?.params.some((p) => p.id === ref.port)) return "param";
  const kind = side === "inputs" ? "ingresso" : "uscita";
  throw new OperationError(
    say(
      `"${ref.module}" has no ${kind === "ingresso" ? "input" : "output"} "${ref.port}"`,
      `"${ref.module}" non ha l'${kind} "${ref.port}"`,
    ),
  );
}

function checkParam(catalog: Catalog, type: string, id: string, param: string, value: number) {
  const spec = moduleSpec(catalog, type)?.params.find((p) => p.id === param);
  if (!spec)
    throw new OperationError(
      say(`"${id}" has no parameter "${param}"`, `"${id}" non ha il parametro "${param}"`),
    );
  if (!Number.isFinite(value) || value < spec.min || value > spec.max) {
    throw new OperationError(
      say(
        `"${id}.${param}" is ${value}, outside ${spec.min}..${spec.max}`,
        `"${id}.${param}" vale ${value}, fuori dall'intervallo ${spec.min}..${spec.max}`,
      ),
    );
  }
}

function checkLabel(label: string): string {
  const trimmed = label.trim();
  if (trimmed === "" || trimmed.length > LABEL_MAX) {
    throw new OperationError(
      say(`a name has 1 to ${LABEL_MAX} characters`, `un nome va da 1 a ${LABEL_MAX} caratteri`),
    );
  }
  return trimmed;
}
