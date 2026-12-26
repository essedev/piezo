// Voices (docs/features/subpatch.md #Voice library (S5)): saved patches with the face of a
// sub-patch, copied into a patch as a definition that keeps the link to where it came from.
// The TypeScript twin of backend/app/patch/voice.py; contracts/voices keeps the two aligned.
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import {
  DEFINITION_NAME_MAX,
  OUTLET,
  SUB_PREFIX,
  type Definition,
  type InnerPatch,
  type Patch,
  type Position,
} from "@engine/patch";
import { freeModuleId, type Operation } from "../../patch/lib/operations";
import { freeDefinitionId } from "./subpatch";

/** A saved patch that cannot become a sub-patch; the message is for the user. */
export class NotAVoice extends Error {}

/** Whether a patch can enter another as a sub-patch: an Outlet to be heard through, and no
 * sub-patches of its own (they do not nest). */
export function isVoice(patch: Patch): boolean {
  return !patch.definitions && patch.modules.some((m) => m.type === OUTLET);
}

/** A saved patch as a definition: its modules, cables, layout and exposed knobs, its name, and
 * the link to it. Scenes and tempo stay behind: they belong to a patch that plays. */
export function voiceDefinition(patch: Patch, name: string, sourcePatchId: string): Definition {
  if (patch.definitions)
    throw new NotAVoice(
      say(
        "holds sub-patches, and sub-patches do not nest",
        "contiene sub-patch, e le sub-patch non si annidano",
      ),
    );
  if (!patch.modules.some((m) => m.type === OUTLET)) {
    throw new NotAVoice(
      say(
        "has no Outlets: inside another patch it would not be heard",
        "non ha Uscite: dentro un'altra patch non si sentirebbe",
      ),
    );
  }
  const inside: InnerPatch = { modules: patch.modules, cables: patch.cables, layout: patch.layout };
  if (patch.macros) inside.macros = patch.macros;
  return {
    name: name.trim().slice(0, DEFINITION_NAME_MAX) || say("Voice", "Voce"),
    source_patch_id: sourcePatchId,
    patch: inside,
  };
}

/** A saved patch to put in a patch as a voice. */
export interface Voice {
  id: string;
  name: string;
  patch: Patch;
}

/** The operations that put a voice in a patch as an instance at `position`: its definition
 * first, unless the patch already holds a copy of the same saved patch, which the new instance
 * shares (a newer version comes in only with refreshVoiceOps). */
export function insertVoiceOps(
  patch: Patch,
  catalog: Catalog,
  voice: Voice,
  position: Position,
): Operation[] {
  const definitions = patch.definitions ?? {};
  let held = Object.entries(definitions).find(([, d]) => d.source_patch_id === voice.id)?.[0];
  const ops: Operation[] = [];
  let scope = patch;
  if (held === undefined) {
    const definition = voiceDefinition(voice.patch, voice.name, voice.id);
    held = freeDefinitionId(patch, definition.name);
    ops.push({ op: "set_definition", id: held, definition });
    scope = { ...patch, definitions: { ...definitions, [held]: definition } };
  }
  const type = `${SUB_PREFIX}${held}`;
  ops.push({ op: "add_module", id: freeModuleId(scope, catalog, type), type, position });
  return ops;
}

/** The operation that brings a definition up to the saved patch it came from, read again: its
 * name stays the one the patch gave it. */
export function refreshVoiceOps(patch: Patch, definitionId: string, voice: Patch): Operation[] {
  const definition = patch.definitions?.[definitionId];
  if (!definition?.source_patch_id)
    throw new NotAVoice(
      say("the sub-patch does not come from the library", "la sub-patch non viene dalla libreria"),
    );
  const fresh = voiceDefinition(voice, definition.name, definition.source_patch_id);
  return [{ op: "set_definition", id: definitionId, definition: fresh }];
}
