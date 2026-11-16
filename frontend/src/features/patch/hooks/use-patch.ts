import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { initialState, patchReducer } from "../lib/history";
import type { Actor, Operation } from "../lib/operations";
import { lastSaveFailed, loadStoredPatch, storePatch, subscribeSaveStatus } from "../lib/storage";

// The patch being edited, with undo and redo, saved locally at every change.
export function usePatch(catalog: Catalog) {
  const reducer = useMemo(() => patchReducer(catalog), [catalog]);
  const [loaded] = useState(() => loadStoredPatch(catalog));
  const [state, dispatch] = useReducer(reducer, loaded.patch, initialState);
  const saveFailed = useSyncExternalStore(subscribeSaveStatus, lastSaveFailed);

  useEffect(() => storePatch(state.patch), [state.patch]);

  const apply = useCallback(
    (ops: Operation[], coalesceKey?: string, actor: Actor = "user") =>
      dispatch({ type: "apply", actor, ops, coalesceKey, at: Date.now() }),
    [],
  );
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);

  return {
    patch: state.patch,
    error: state.error,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    notice:
      loaded.notice ?? (saveFailed ? "Non riesco a salvare la patch in questo browser." : null),
    apply,
    undo,
    redo,
  };
}
