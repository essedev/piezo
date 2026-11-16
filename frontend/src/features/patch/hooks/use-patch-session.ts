import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import type { Actor, Operation } from "../lib/operations";
import { usePatch } from "./use-patch";

// Where the live patch lives and how edits reach it. The canvas and the menus only read
// `patch` and send operations through this shape. Today the patch lives in this browser, with
// local undo and storage; a server-backed session (operations applied optimistically, then
// realigned to the server's version on rejection) can implement the same shape.
export interface PatchSession {
  patch: Patch;
  // Why the last edit was refused, until the next one goes through.
  error: string | null;
  // Problems loading or saving the patch that the user should know about.
  notice: string | null;
  canUndo: boolean;
  canRedo: boolean;
  // Consecutive edits with the same coalesceKey (a knob being turned) undo as one.
  apply: (ops: Operation[], coalesceKey?: string, actor?: Actor) => void;
  undo: () => void;
  redo: () => void;
}

export function usePatchSession(catalog: Catalog): PatchSession {
  return usePatch(catalog);
}
