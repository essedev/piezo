// Every change to a patch is an operation: plain data with an inverse. The canvas and the
// MCP tools (M3) produce the same operations, so undo, history and sync work for both.
import type { Catalog } from "@engine/piezo_engine";
import {
  MODULE_ID,
  cableKey,
  isCableColor,
  moduleSpec,
  nextCableColor,
  patchErrors,
  withAllParams,
  type Cable,
  type Patch,
  type PortRef,
  type Position,
} from "@engine/patch";

export type Actor = "user" | "llm";

export type Operation =
  | {
      op: "add_module";
      id: string;
      type: string;
      position: Position;
      params?: Record<string, number>;
      index?: number; // position in the module list, to restore it on undo
    }
  | { op: "remove_module"; id: string }
  | { op: "move_module"; id: string; position: Position }
  | { op: "connect"; from: PortRef; to: PortRef; color?: number; index?: number }
  | { op: "disconnect"; from: PortRef; to: PortRef }
  | { op: "set_cable_color"; from: PortRef; to: PortRef; color: number }
  | { op: "set_param"; module: string; param: string; value: number }
  | { op: "replace_patch"; patch: Patch };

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
  switch (op.op) {
    case "add_module": {
      if (!MODULE_ID.test(op.id)) throw new OperationError(`id di modulo non valido: "${op.id}"`);
      if (findModule(patch, op.id)) throw new OperationError(`il modulo "${op.id}" esiste già`);
      if (!moduleSpec(catalog, op.type)) {
        throw new OperationError(`tipo di modulo sconosciuto: "${op.type}"`);
      }
      const module = withAllParams({ id: op.id, type: op.type, params: {} }, catalog);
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
      if (index < 0) throw new OperationError(`il modulo "${op.id}" non esiste`);
      const module = patch.modules[index];
      const touches = (c: Cable) => c.from.module === op.id || c.to.module === op.id;
      const reconnect: Operation[] = [];
      const colors = { ...patch.layout.cables };
      patch.cables.forEach((c, i) => {
        if (!touches(c)) return;
        const key = cableKey(c);
        reconnect.push({ op: "connect", from: c.from, to: c.to, color: colors[key], index: i });
        delete colors[key];
      });
      const { [op.id]: position, ...positions } = patch.layout.modules;
      return {
        patch: {
          ...patch,
          modules: patch.modules.filter((m) => m.id !== op.id),
          cables: patch.cables.filter((c) => !touches(c)),
          layout: { modules: positions, cables: colors },
        },
        inverse: [
          {
            op: "add_module",
            id: module.id,
            type: module.type,
            params: { ...module.params },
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
        throw new OperationError(`il modulo "${op.id}" non esiste`);
      }
      if (!Number.isFinite(op.position.x) || !Number.isFinite(op.position.y)) {
        throw new OperationError("posizione non valida");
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
      checkPort(patch, catalog, cable.to, "inputs");
      const key = cableKey(cable);
      if (patch.cables.some((c) => cableKey(c) === key)) {
        throw new OperationError(`il cavo ${key} esiste già`);
      }
      if (op.color !== undefined && !isCableColor(op.color)) {
        throw new OperationError(`colore del cavo non valido: ${op.color}`);
      }
      const cables = [...patch.cables];
      cables.splice(op.index ?? cables.length, 0, cable);
      const color = op.color ?? nextCableColor(patch);
      return {
        patch: {
          ...patch,
          cables,
          layout: { ...patch.layout, cables: { ...patch.layout.cables, [key]: color } },
        },
        inverse: [{ op: "disconnect", from: cable.from, to: cable.to }],
      };
    }
    case "disconnect": {
      const key = cableKey(op);
      const index = patch.cables.findIndex((c) => cableKey(c) === key);
      if (index < 0) throw new OperationError(`il cavo ${key} non esiste`);
      const { [key]: color, ...colors } = patch.layout.cables;
      return {
        patch: {
          ...patch,
          cables: patch.cables.filter((_, i) => i !== index),
          layout: { ...patch.layout, cables: colors },
        },
        inverse: [{ op: "connect", from: op.from, to: op.to, color, index }],
      };
    }
    case "set_cable_color": {
      const key = cableKey(op);
      if (!patch.cables.some((c) => cableKey(c) === key)) {
        throw new OperationError(`il cavo ${key} non esiste`);
      }
      if (!isCableColor(op.color))
        throw new OperationError(`colore del cavo non valido: ${op.color}`);
      const before = patch.layout.cables[key] ?? 0;
      return {
        patch: {
          ...patch,
          layout: { ...patch.layout, cables: { ...patch.layout.cables, [key]: op.color } },
        },
        inverse: [{ op: "set_cable_color", from: op.from, to: op.to, color: before }],
      };
    }
    case "set_param": {
      const module = findModule(patch, op.module);
      if (!module) throw new OperationError(`il modulo "${op.module}" non esiste`);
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
    case "replace_patch": {
      const errors = patchErrors(op.patch, catalog);
      if (errors.length > 0) throw new OperationError(`patch non valida: ${errors.join("; ")}`);
      return { patch: op.patch, inverse: [{ op: "replace_patch", patch }] };
    }
  }
}

// The first free id named after the module's character, always numbered: "cristallo-1",
// "cristallo-2"... It reads well in Italian, never repeats the technical kind, and tells
// which instance it is. Lowercase ASCII, as the engine's ranks need.
export function freeModuleId(patch: Patch, catalog: Catalog, type: string): string {
  const label = moduleSpec(catalog, type)?.label ?? type;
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

function findModule(patch: Patch, id: string) {
  return patch.modules.find((m) => m.id === id);
}

function checkPort(patch: Patch, catalog: Catalog, ref: PortRef, side: "inputs" | "outputs") {
  const module = findModule(patch, ref.module);
  if (!module) throw new OperationError(`il modulo "${ref.module}" non esiste`);
  const spec = moduleSpec(catalog, module.type);
  if (!spec?.[side].some((p) => p.id === ref.port)) {
    const kind = side === "inputs" ? "ingresso" : "uscita";
    throw new OperationError(`"${ref.module}" non ha l'${kind} "${ref.port}"`);
  }
}

function checkParam(catalog: Catalog, type: string, id: string, param: string, value: number) {
  const spec = moduleSpec(catalog, type)?.params.find((p) => p.id === param);
  if (!spec) throw new OperationError(`"${id}" non ha il parametro "${param}"`);
  if (!Number.isFinite(value) || value < spec.min || value > spec.max) {
    throw new OperationError(
      `"${id}.${param}" vale ${value}, fuori dall'intervallo ${spec.min}..${spec.max}`,
    );
  }
}
