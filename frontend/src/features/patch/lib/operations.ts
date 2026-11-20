// Every change to a patch is an operation: plain data with an inverse. The canvas and the
// MCP tools (M3) produce the same operations, so undo, history and sync work for both.
import type { Catalog } from "@engine/piezo_engine";
import {
  MAX_AMOUNT,
  MODULE_ID,
  cableKey,
  frameErrors,
  moduleSpec,
  patchErrors,
  withAllParams,
  type Cable,
  type Frame,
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
  // amount only for a cable into a parameter, where it is required
  | { op: "connect"; from: PortRef; to: PortRef; amount?: number; index?: number }
  | { op: "disconnect"; from: PortRef; to: PortRef }
  | { op: "set_amount"; from: PortRef; to: PortRef; amount: number }
  | { op: "set_param"; module: string; param: string; value: number }
  // Creates a frame, or moves, resizes or renames one: the whole frame each time
  | { op: "set_frame"; id: string; frame: Frame }
  | { op: "remove_frame"; id: string }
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
      const key = cableKey(cable);
      if (checkPort(patch, catalog, cable.to, "inputs") === "param") {
        if (op.amount === undefined) {
          throw new OperationError(`il cavo ${key} va in un parametro: serve la profondità`);
        }
        cable.amount = checkAmount(op.amount);
      } else if (op.amount !== undefined) {
        throw new OperationError(`il cavo ${key} va in un ingresso: non ha profondità`);
      }
      if (patch.cables.some((c) => cableKey(c) === key)) {
        throw new OperationError(`il cavo ${key} esiste già`);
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
      if (index < 0) throw new OperationError(`il cavo ${key} non esiste`);
      return {
        patch: { ...patch, cables: patch.cables.filter((_, i) => i !== index) },
        inverse: [connectOp(patch.cables[index], index)],
      };
    }
    case "set_amount": {
      const key = cableKey(op);
      const index = patch.cables.findIndex((c) => cableKey(c) === key);
      if (index < 0) throw new OperationError(`il cavo ${key} non esiste`);
      const before = patch.cables[index].amount;
      if (before === undefined) {
        throw new OperationError(`il cavo ${key} va in un ingresso: non ha profondità`);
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
    case "set_frame": {
      const frame = { ...op.frame };
      const errors = frameErrors(op.id, frame);
      if (errors.length > 0) throw new OperationError(`cornice non valida: ${errors.join("; ")}`);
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
      if (!before) throw new OperationError(`la cornice "${op.id}" non esiste`);
      const { [op.id]: _removed, ...frames } = patch.layout.frames ?? {};
      return {
        patch: withFrames(patch, frames),
        inverse: [{ op: "set_frame", id: op.id, frame: { ...before } }],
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

// The patch with these frames; the key goes away with the last one, as a patch without frames
// has none.
function withFrames(patch: Patch, frames: Record<string, Frame>): Patch {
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
      `profondità ${amount} fuori dall'intervallo -${MAX_AMOUNT}..${MAX_AMOUNT}`,
    );
  }
  return amount;
}

function findModule(patch: Patch, id: string) {
  return patch.modules.find((m) => m.id === id);
}

// Where a cable end lands: a port, or a parameter for the input side (patch v3).
function checkPort(
  patch: Patch,
  catalog: Catalog,
  ref: PortRef,
  side: "inputs" | "outputs",
): "port" | "param" {
  const module = findModule(patch, ref.module);
  if (!module) throw new OperationError(`il modulo "${ref.module}" non esiste`);
  const spec = moduleSpec(catalog, module.type);
  if (spec?.[side].some((p) => p.id === ref.port)) return "port";
  if (side === "inputs" && spec?.params.some((p) => p.id === ref.port)) return "param";
  const kind = side === "inputs" ? "ingresso" : "uscita";
  throw new OperationError(`"${ref.module}" non ha l'${kind} "${ref.port}"`);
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
