// What the page says when an MCP client changes the live patch or plays a note: one short
// sentence naming the client and what it did, with the modules' character names
// (docs/features/mcp.md). Pure functions over the patch the change applied to.
import type { Catalog } from "@engine/piezo_engine";
import { moduleSpec, patchCatalog, type Patch } from "@engine/patch";
import type { Operation } from "./operations";

/** A notice about a change or a note from an MCP client. */
export interface RemoteNotice {
  // Grows with every notice, so the same text twice still counts as a new one.
  id: number;
  text: string;
  // The reason the client gave for the change, if any.
  note: string | null;
  // The version the change produced, null for a note: undo is offered while it is the newest.
  version: number | null;
  undoable: boolean;
}

function moduleLabel(patch: Patch, catalog: Catalog, id: string): string {
  const module = patch.modules.find((m) => m.id === id);
  return module?.label ?? (module && moduleSpec(catalog, module.type)?.label) ?? id;
}

// The label of a parameter, or undefined when the id is not a parameter of the module.
function paramLabel(patch: Patch, catalog: Catalog, id: string, param: string) {
  const module = patch.modules.find((m) => m.id === id);
  const spec = module && moduleSpec(catalog, module.type);
  return spec?.params.find((p) => p.id === param)?.label;
}

function joinItalian(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`;
}

/** One operation in a few Italian words, read against the patch before it. */
export function describeOperation(op: Operation, before: Patch, base: Catalog): string {
  const catalog = patchCatalog(base, before);
  const label = (id: string) => moduleLabel(before, catalog, id);
  if (op.op !== "set_definition" && "definition" in op && typeof op.definition === "string") {
    return `ha cambiato la sub-patch ${before.definitions?.[op.definition]?.name ?? op.definition}`;
  }
  switch (op.op) {
    case "add_module":
      return `ha aggiunto ${moduleSpec(catalog, op.type)?.label ?? op.type}`;
    case "remove_module":
      return `ha tolto ${label(op.id)}`;
    case "move_module":
      return `ha spostato ${label(op.id)}`;
    case "connect": {
      const param = paramLabel(before, catalog, op.to.module, op.to.port);
      return param
        ? `ha collegato ${label(op.from.module)} a ${param} di ${label(op.to.module)}`
        : `ha collegato ${label(op.from.module)} a ${label(op.to.module)}`;
    }
    case "set_amount": {
      const param = paramLabel(before, catalog, op.to.module, op.to.port) ?? op.to.port;
      return `ha cambiato quanto ${label(op.from.module)} muove ${param} di ${label(op.to.module)}`;
    }
    case "disconnect":
      return `ha scollegato ${label(op.from.module)} da ${label(op.to.module)}`;
    case "set_param": {
      const param = paramLabel(before, catalog, op.module, op.param) ?? op.param;
      return `ha regolato ${param} di ${label(op.module)}`;
    }
    case "set_frame":
      return before.layout.frames?.[op.id]
        ? `ha cambiato la cornice ${op.frame.title}`
        : `ha aggiunto la cornice ${op.frame.title}`;
    case "remove_frame":
      return `ha tolto la cornice ${before.layout.frames?.[op.id]?.title ?? op.id}`;
    case "set_label":
      return op.label ? `ha chiamato ${label(op.module)} «${op.label}»` : `ha tolto un nome`;
    case "set_macro":
      return `ha esposto la manopola ${op.macro.label}`;
    case "remove_macro":
      return "ha tolto una manopola esposta";
    case "set_scene":
      return before.scenes?.[op.id]
        ? `ha cambiato la scena ${op.scene.name}`
        : `ha salvato la scena ${op.scene.name}`;
    case "remove_scene":
      return `ha tolto la scena ${before.scenes?.[op.id]?.name ?? op.id}`;
    case "recall_scene":
      return `ha richiamato la scena ${before.scenes?.[op.id]?.name ?? op.id}`;
    case "set_tempo":
      return op.tempo ? "ha scelto il Pendolo delle battute" : "ha tolto il Pendolo delle battute";
    case "set_definition":
      return before.definitions?.[op.id]
        ? `ha cambiato la sub-patch ${op.definition.name}`
        : `ha creato la sub-patch ${op.definition.name}`;
    case "remove_definition":
      return `ha tolto la sub-patch ${before.definitions?.[op.id]?.name ?? op.id}`;
    case "replace_patch":
      return "ha sostituito la patch";
  }
}

/** The sentence for a change made by an MCP client. */
export function changeText(
  client: string,
  kind: "do" | "undo" | "redo",
  ops: Operation[],
  before: Patch,
  catalog: Catalog,
): string {
  if (kind === "undo") return `${client} ha annullato l'ultima modifica`;
  if (kind === "redo") return `${client} ha ripetuto una modifica`;
  if (ops.length > 0 && ops.every((op) => op.op === "add_module" && !op.definition)) {
    const scope = patchCatalog(catalog, before);
    const labels = ops.map((op) =>
      op.op === "add_module" ? (moduleSpec(scope, op.type)?.label ?? op.type) : "",
    );
    return `${client} ha aggiunto ${joinItalian(labels)}`;
  }
  const first = ops[0] ? describeOperation(ops[0], before, catalog) : "ha modificato la patch";
  const others = ops.length - 1;
  if (others <= 0) return `${client} ${first}`;
  return `${client} ${first} e ${others === 1 ? "un'altra modifica" : `altre ${others} modifiche`}`;
}

/** The sentence for a test note; the audio may be off, and then it cannot be heard. */
export function testNoteText(client: string, audible: boolean): string {
  const base = `${client} suona una nota di prova`;
  return audible ? base : `${base}: accendi l'audio per sentirla`;
}
