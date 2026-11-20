// What the display modules show (a scope's traces, a spectrum's bands), carried from the audio
// thread to the page: one slot per display module, in the order they come in the patch, which
// the worklet fills after every render and the page reads once per frame.
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";

/** Display modules a patch can show at once: the ones after these stay blank. */
export const MAX_DISPLAYS = 16;
/** Floats in a slot: room for the largest display in the catalog. */
export const DISPLAY_SLOT = 1024;

/** The buffer the worklet writes and the page reads. */
export function createDisplays(): SharedArrayBuffer {
  return new SharedArrayBuffer(MAX_DISPLAYS * DISPLAY_SLOT * 4);
}

/** A display module of the patch and where its picture sits in the buffer. */
export interface DisplaySlot {
  moduleId: string;
  size: number;
  offset: number; // in floats
}

/** The slots of a patch's display modules, the same on both sides for the same patch. */
export function displaySlots(patch: Pick<Patch, "modules">, catalog: Catalog): DisplaySlot[] {
  const slots: DisplaySlot[] = [];
  for (const module of patch.modules) {
    const spec = catalog.modules.find((m) => m.type === module.type);
    if (!spec?.display || slots.length === MAX_DISPLAYS) continue;
    const size = Math.min(spec.display_size, DISPLAY_SLOT);
    slots.push({ moduleId: module.id, size, offset: slots.length * DISPLAY_SLOT });
  }
  return slots;
}
