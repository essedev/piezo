// What the page says when an MCP client changes the live patch or plays a note: one short
// sentence naming the client and what it did, with the modules' character names
// (docs/features/mcp.md). Pure functions over the patch the change applied to.
import { say } from "@engine/locale";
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

/** What to call an MCP client that did not give its name. */
export const unnamedClient = () => say("An MCP client", "Un client MCP");

function joined(items: string[]): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${say("and", "e")} ${items.at(-1)}`;
}

/** One operation in a few words, read against the patch before it. */
export function describeOperation(op: Operation, before: Patch, base: Catalog): string {
  const catalog = patchCatalog(base, before);
  const label = (id: string) => moduleLabel(before, catalog, id);
  if (op.op !== "set_definition" && "definition" in op && typeof op.definition === "string") {
    return say(
      `changed the sub-patch ${before.definitions?.[op.definition]?.name ?? op.definition}`,
      `ha cambiato la sub-patch ${before.definitions?.[op.definition]?.name ?? op.definition}`,
    );
  }
  switch (op.op) {
    case "add_module":
      return say(
        `added ${moduleSpec(catalog, op.type)?.label ?? op.type}`,
        `ha aggiunto ${moduleSpec(catalog, op.type)?.label ?? op.type}`,
      );
    case "remove_module":
      return say(`removed ${label(op.id)}`, `ha tolto ${label(op.id)}`);
    case "move_module":
      return say(`moved ${label(op.id)}`, `ha spostato ${label(op.id)}`);
    case "connect": {
      const param = paramLabel(before, catalog, op.to.module, op.to.port);
      return param
        ? say(
            `connected ${label(op.from.module)} to ${param} of ${label(op.to.module)}`,
            `ha collegato ${label(op.from.module)} a ${param} di ${label(op.to.module)}`,
          )
        : say(
            `connected ${label(op.from.module)} to ${label(op.to.module)}`,
            `ha collegato ${label(op.from.module)} a ${label(op.to.module)}`,
          );
    }
    case "set_amount": {
      const param = paramLabel(before, catalog, op.to.module, op.to.port) ?? op.to.port;
      return say(
        `changed how much ${label(op.from.module)} moves ${param} of ${label(op.to.module)}`,
        `ha cambiato quanto ${label(op.from.module)} muove ${param} di ${label(op.to.module)}`,
      );
    }
    case "disconnect":
      return say(
        `disconnected ${label(op.from.module)} from ${label(op.to.module)}`,
        `ha scollegato ${label(op.from.module)} da ${label(op.to.module)}`,
      );
    case "set_param": {
      const param = paramLabel(before, catalog, op.module, op.param) ?? op.param;
      return say(
        `set ${param} of ${label(op.module)}`,
        `ha regolato ${param} di ${label(op.module)}`,
      );
    }
    case "set_frame":
      return before.layout.frames?.[op.id]
        ? say(`changed the frame ${op.frame.title}`, `ha cambiato la cornice ${op.frame.title}`)
        : say(`added the frame ${op.frame.title}`, `ha aggiunto la cornice ${op.frame.title}`);
    case "remove_frame":
      return say(
        `removed the frame ${before.layout.frames?.[op.id]?.title ?? op.id}`,
        `ha tolto la cornice ${before.layout.frames?.[op.id]?.title ?? op.id}`,
      );
    case "set_label":
      return op.label
        ? say(
            `named ${label(op.module)} “${op.label}”`,
            `ha chiamato ${label(op.module)} «${op.label}»`,
          )
        : say(`removed a name`, `ha tolto un nome`);
    case "set_macro":
      return say(`exposed the knob ${op.macro.label}`, `ha esposto la manopola ${op.macro.label}`);
    case "remove_macro":
      return say("removed an exposed knob", "ha tolto una manopola esposta");
    case "set_scene":
      return before.scenes?.[op.id]
        ? say(`changed the scene ${op.scene.name}`, `ha cambiato la scena ${op.scene.name}`)
        : say(`saved the scene ${op.scene.name}`, `ha salvato la scena ${op.scene.name}`);
    case "remove_scene":
      return say(
        `removed the scene ${before.scenes?.[op.id]?.name ?? op.id}`,
        `ha tolto la scena ${before.scenes?.[op.id]?.name ?? op.id}`,
      );
    case "recall_scene":
      return say(
        `recalled the scene ${before.scenes?.[op.id]?.name ?? op.id}`,
        `ha richiamato la scena ${before.scenes?.[op.id]?.name ?? op.id}`,
      );
    case "set_tempo":
      return op.tempo
        ? say("chose the Pendulum that counts the bars", "ha scelto il Pendolo delle battute")
        : say("removed the Pendulum that counts the bars", "ha tolto il Pendolo delle battute");
    case "set_definition":
      return before.definitions?.[op.id]
        ? say(
            `changed the sub-patch ${op.definition.name}`,
            `ha cambiato la sub-patch ${op.definition.name}`,
          )
        : say(
            `made the sub-patch ${op.definition.name}`,
            `ha creato la sub-patch ${op.definition.name}`,
          );
    case "remove_definition":
      return say(
        `removed the sub-patch ${before.definitions?.[op.id]?.name ?? op.id}`,
        `ha tolto la sub-patch ${before.definitions?.[op.id]?.name ?? op.id}`,
      );
    case "replace_patch":
      return say("replaced the patch", "ha sostituito la patch");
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
  if (kind === "undo")
    return say(`${client} undid the last change`, `${client} ha annullato l'ultima modifica`);
  if (kind === "redo") return say(`${client} redid a change`, `${client} ha ripetuto una modifica`);
  if (ops.length > 0 && ops.every((op) => op.op === "add_module" && !op.definition)) {
    const scope = patchCatalog(catalog, before);
    const labels = ops.map((op) =>
      op.op === "add_module" ? (moduleSpec(scope, op.type)?.label ?? op.type) : "",
    );
    return say(`${client} added ${joined(labels)}`, `${client} ha aggiunto ${joined(labels)}`);
  }
  const first = ops[0]
    ? describeOperation(ops[0], before, catalog)
    : say("changed the patch", "ha modificato la patch");
  const others = ops.length - 1;
  if (others <= 0) return `${client} ${first}`;
  const more =
    others === 1
      ? say("another change", "un'altra modifica")
      : say(`${others} more changes`, `altre ${others} modifiche`);
  return `${client} ${first} ${say("and", "e")} ${more}`;
}

/** The sentence for a test note; the audio may be off, and then it cannot be heard. */
export function testNoteText(client: string, audible: boolean): string {
  const base = say(`${client} plays a test note`, `${client} suona una nota di prova`);
  return audible
    ? base
    : say(`${base}: turn on the audio to hear it`, `${base}: accendi l'audio per sentirla`);
}
