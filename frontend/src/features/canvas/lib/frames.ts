// Frames on the canvas: which modules a frame holds, and the name of a new one. Pure.
import { say } from "@engine/locale";
import type { Frame, Patch, Position } from "@engine/patch";

/** The size a new frame starts with, in canvas px. */
export const NEW_FRAME = { width: 640, height: 360 };

/** The modules whose top left corner lies inside the frame: the ones it carries when moved. */
export function modulesInside(patch: Patch, frame: Frame): string[] {
  return patch.modules
    .map((m) => m.id)
    .filter((id) => {
      const p: Position | undefined = patch.layout.modules[id];
      return (
        p !== undefined &&
        p.x >= frame.x &&
        p.y >= frame.y &&
        p.x <= frame.x + frame.width &&
        p.y <= frame.y + frame.height
      );
    });
}

/** The first free frame id and its title: "cornice-1" and "Frame 1", then 2... The
 * id is the same in every language: it lives in the patch. */
export function freeFrame(patch: Patch): { id: string; title: string } {
  for (let n = 1; ; n++) {
    if (!patch.layout.frames?.[`cornice-${n}`])
      return { id: `cornice-${n}`, title: say(`Frame ${n}`, `Cornice ${n}`) };
  }
}

/** The id of a frame's node on the canvas: kept apart from module ids, which have no colon. */
export function frameNodeId(frameId: string): string {
  return `frame:${frameId}`;
}

/** The frame id of a canvas node, or null for a module. */
export function frameIdOf(nodeId: string): string | null {
  return nodeId.startsWith("frame:") ? nodeId.slice("frame:".length) : null;
}
