// Sub-patches in the page (docs/features/subpatch.md #Page): the inside of a definition shown
// as a patch of its own, operations bound to a definition, and a sub-patch made from a
// selection of modules as one group of operations.
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import {
  INLET,
  LABEL_MAX,
  OUTLET,
  PATCH_SCHEMA_VERSION,
  SUB_PREFIX,
  cableKey,
  moduleSpec,
  patchCatalog,
  type Cable,
  type Definition,
  type InnerPatch,
  type Patch,
  type PatchModule,
  type PortRef,
} from "@engine/patch";
import { definitionOf } from "@engine/unroll";
import { freeModuleId, type Operation } from "../../patch/lib/operations";

/** Where the canvas is: inside an instance of a definition. */
export interface Scope {
  instance: string;
  definition: string;
}

/** The inside of a definition as a patch, for the canvas to draw it like any patch. */
export function insideAsPatch(inside: InnerPatch): Patch {
  return { schema_version: PATCH_SCHEMA_VERSION, ...inside };
}

/** The scope of an instance, or null when the module is not a sub-patch instance. */
export function scopeOf(patch: Patch, moduleId: string): Scope | null {
  const module = patch.modules.find((m) => m.id === moduleId);
  const definition = module && definitionOf(module);
  return definition && patch.definitions?.[definition] ? { instance: moduleId, definition } : null;
}

/** Whether a scope still points at an instance of its definition in this patch. */
export function scopeHolds(patch: Patch, scope: Scope): boolean {
  const found = scopeOf(patch, scope.instance);
  return found !== null && found.definition === scope.definition;
}

// The operations the canvas makes on what it shows: inside a definition they carry it.
const GRAPH_OPS = new Set<Operation["op"]>([
  "add_module",
  "remove_module",
  "move_module",
  "connect",
  "disconnect",
  "set_amount",
  "set_param",
  "set_frame",
  "remove_frame",
  "set_label",
  "set_macro",
  "remove_macro",
]);

/** The canvas's operations bound to a definition: they then apply inside it. */
export function scopedOps(ops: Operation[], definition: string): Operation[] {
  return ops.map((op) => (GRAPH_OPS.has(op.op) ? ({ ...op, definition } as Operation) : op));
}

/** A definition id from a name, free in the patch: "voce", "voce-2"... */
export function freeDefinitionId(patch: Patch, name: string): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/^[^a-z]+/, "") || "sub-patch";
  if (!patch.definitions?.[base]) return base;
  for (let n = 2; ; n++) {
    if (!patch.definitions[`${base}-${n}`]) return `${base}-${n}`;
  }
}

/** The operation that exposes a parameter of an inner module as a knob of the sub-patch: the
 * whole range, its current value as the default, its name. */
export function exposeOp(
  inside: Patch,
  catalog: Catalog,
  moduleId: string,
  paramId: string,
): Operation | null {
  const module = inside.modules.find((m) => m.id === moduleId);
  const param = module && moduleSpec(catalog, module.type)?.params.find((p) => p.id === paramId);
  if (!module || !param) return null;
  const taken = new Set([
    ...(inside.macros ?? []).map((m) => m.id),
    ...inside.modules.filter((m) => m.type === INLET).map((m) => m.id),
  ]);
  const base = `${moduleId}-${paramId}`.replace(/[^a-z0-9_-]+/g, "-").slice(0, 60);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return {
    op: "set_macro",
    macro: {
      id,
      label:
        `${module.label ?? moduleSpec(catalog, module.type)?.label ?? moduleId} ${param.label}`.slice(
          0,
          LABEL_MAX,
        ),
      min: param.min,
      max: param.max,
      default: module.params[paramId] ?? param.default,
      unit: param.unit,
      scale: param.scale,
      targets: [{ module: moduleId, param: paramId, min: param.min, max: param.max }],
    },
  };
}

/** The exposed knob that moves a parameter inside, if one does. */
export function knobMoving(inside: Patch, moduleId: string, paramId: string) {
  return inside.macros?.find((m) =>
    m.targets.some((t) => t.module === moduleId && t.param === paramId),
  );
}

export class SelectionError extends Error {}

// Room left of the inside for the inlets, right for the outlets, in canvas px.
const JACK_COLUMN = 300;
const JACK_ROW = 120;

/**
 * The operations that close a selection of modules in a new sub-patch, one undo step: the
 * definition (the modules with their cables between them, an inlet for each outside output
 * that reaches them, an outlet for each of their outputs that goes out), the modules taken
 * away, the instance where they were, and the outside cables plugged into its jacks.
 */
export function subPatchFromSelection(
  patch: Patch,
  catalog: Catalog,
  ids: string[],
  name: string,
): { ops: Operation[]; definition: string; instance: string } {
  const chosen = new Set(ids);
  const modules = patch.modules.filter((m) => chosen.has(m.id));
  if (modules.length === 0)
    throw new SelectionError(say("choose at least one module", "scegli almeno un modulo"));
  if (modules.some((m) => m.type.startsWith(SUB_PREFIX))) {
    throw new SelectionError(
      say("a sub-patch cannot hold others", "una sub-patch non ne contiene altre"),
    );
  }
  const scope = patchCatalog(catalog, patch);
  const positions = modules.map((m) => patch.layout.modules[m.id] ?? { x: 0, y: 0 });
  const left = Math.min(...positions.map((p) => p.x));
  const top = Math.min(...positions.map((p) => p.y));

  const inner: PatchModule[] = modules.map((m) => ({ ...m, params: { ...m.params } }));
  const layout: Record<string, { x: number; y: number }> = {};
  modules.forEach((m, i) => {
    layout[m.id] = { x: positions[i].x - left + JACK_COLUMN, y: positions[i].y - top };
  });
  const innerCables: Cable[] = [];
  const outerCables: Cable[] = [];
  const inlets = new Map<string, string>();
  const outlets = new Map<string, string>();
  const definition = freeDefinitionId(patch, name);
  const withDefinition: Patch = {
    ...patch,
    definitions: { ...patch.definitions, [definition]: { name, patch: emptyInside() } },
  };
  const instance = freeModuleId(withDefinition, catalog, `${SUB_PREFIX}${definition}`);
  const labelOf = (ref: PortRef, side: "inputs" | "outputs") => {
    const module = patch.modules.find((m) => m.id === ref.module);
    const spec = module && moduleSpec(scope, module.type);
    const port = spec?.[side].find((p) => p.id === ref.port)?.label ?? ref.port;
    return `${module?.label ?? spec?.label ?? ref.module} ${port}`.slice(0, LABEL_MAX);
  };
  for (const cable of patch.cables) {
    const from = chosen.has(cable.from.module);
    const to = chosen.has(cable.to.module);
    if (from && to) {
      innerCables.push(cable);
    } else if (to) {
      const source = `${cable.from.module}.${cable.from.port}`;
      let inlet = inlets.get(source);
      if (!inlet) {
        inlet = `ingresso-${inlets.size + 1}`;
        inlets.set(source, inlet);
        inner.push({ id: inlet, type: INLET, params: {}, label: labelOf(cable.from, "outputs") });
        layout[inlet] = { x: 0, y: (inlets.size - 1) * JACK_ROW };
        outerCables.push({ from: cable.from, to: { module: instance, port: inlet } });
      }
      const into: Cable = { from: { module: inlet, port: "out" }, to: cable.to };
      if (cable.amount !== undefined) into.amount = cable.amount;
      innerCables.push(into);
    } else if (from) {
      const source = `${cable.from.module}.${cable.from.port}`;
      let outlet = outlets.get(source);
      if (!outlet) {
        outlet = `uscita-${outlets.size + 1}`;
        outlets.set(source, outlet);
        inner.push({ id: outlet, type: OUTLET, params: {}, label: labelOf(cable.from, "outputs") });
        innerCables.push({ from: cable.from, to: { module: outlet, port: "in" } });
      }
      const out: Cable = { from: { module: instance, port: outlet }, to: cable.to };
      if (cable.amount !== undefined) out.amount = cable.amount;
      outerCables.push(out);
    }
  }
  const width = Math.max(0, ...Object.values(layout).map((p) => p.x));
  [...outlets.values()].forEach((outlet, i) => {
    layout[outlet] = { x: width + JACK_COLUMN, y: i * JACK_ROW };
  });
  const made: Definition = {
    name,
    patch: { modules: inner, cables: innerCables, layout: { modules: layout } },
  };
  const ops: Operation[] = [
    { op: "set_definition", id: definition, definition: made },
    ...modules.map((m): Operation => ({ op: "remove_module", id: m.id })),
    {
      op: "add_module",
      id: instance,
      type: `${SUB_PREFIX}${definition}`,
      position: { x: left, y: top },
    },
    ...dedupe(outerCables).map((c): Operation => ({
      op: "connect",
      from: c.from,
      to: c.to,
      ...(c.amount !== undefined ? { amount: c.amount } : {}),
    })),
  ];
  return { ops, definition, instance };
}

function emptyInside(): InnerPatch {
  return { modules: [], cables: [], layout: { modules: {} } };
}

function dedupe(cables: Cable[]): Cable[] {
  const seen = new Set<string>();
  return cables.filter((c) => {
    const key = cableKey(c);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
