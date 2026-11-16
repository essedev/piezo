// The patch with its undo and redo stacks: a pure reducer over operations.
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import { OperationError, applyOperations, type Actor, type Operation } from "./operations";

const MAX_ENTRIES = 500;
// Consecutive edits with the same key (a slider being dragged) merge into one entry.
const COALESCE_MS = 800;

export interface Entry {
  actor: Actor;
  ops: Operation[];
  inverse: Operation[];
  at: number;
  coalesceKey?: string;
}

export interface PatchState {
  patch: Patch;
  past: Entry[];
  future: Entry[];
  error: string | null;
}

export type PatchAction =
  | { type: "apply"; actor: Actor; ops: Operation[]; at: number; coalesceKey?: string }
  | { type: "undo" }
  | { type: "redo" };

export function initialState(patch: Patch): PatchState {
  return { patch, past: [], future: [], error: null };
}

export function patchReducer(catalog: Catalog) {
  return (state: PatchState, action: PatchAction): PatchState => {
    try {
      switch (action.type) {
        case "apply": {
          if (action.ops.length === 0) return state;
          const applied = applyOperations(state.patch, action.ops, catalog);
          const last = state.past.at(-1);
          const merge =
            action.coalesceKey !== undefined &&
            last?.coalesceKey === action.coalesceKey &&
            last.actor === action.actor &&
            action.at - last.at < COALESCE_MS;
          const entry: Entry = merge
            ? { ...last, ops: action.ops, at: action.at }
            : {
                actor: action.actor,
                ops: action.ops,
                inverse: applied.inverse,
                at: action.at,
                coalesceKey: action.coalesceKey,
              };
          const past = merge ? [...state.past.slice(0, -1), entry] : [...state.past, entry];
          return {
            patch: applied.patch,
            past: past.slice(-MAX_ENTRIES),
            future: [],
            error: null,
          };
        }
        case "undo": {
          const entry = state.past.at(-1);
          if (!entry) return state;
          const applied = applyOperations(state.patch, entry.inverse, catalog);
          return {
            patch: applied.patch,
            past: state.past.slice(0, -1),
            future: [...state.future, entry],
            error: null,
          };
        }
        case "redo": {
          const entry = state.future.at(-1);
          if (!entry) return state;
          const applied = applyOperations(state.patch, entry.ops, catalog);
          return {
            patch: applied.patch,
            past: [...state.past, { ...entry, inverse: applied.inverse }],
            future: state.future.slice(0, -1),
            error: null,
          };
        }
      }
    } catch (error) {
      if (!(error instanceof OperationError)) throw error;
      return { ...state, error: error.message };
    }
  };
}
