import { useCallback, useMemo, useState } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { INLET, OUTLET, innerCatalog, patchCatalog, type Patch } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import { insideAsPatch, scopeHolds, scopeOf, scopedOps, type Scope } from "../lib/subpatch";

/** What the canvas shows and edits: the patch, or the inside of the sub-patch the user entered. */
export interface CanvasView {
  scope: Scope | null;
  // The graph drawn, as a patch, and the catalog its modules are read with.
  patch: Patch;
  catalog: Catalog;
  // The catalog the palette and the menus offer: no jacks outside a definition.
  addable: Catalog;
  apply: (ops: Operation[], coalesceKey?: string) => void;
  enter: (moduleId: string) => void;
  exit: () => void;
}

/**
 * The canvas inside a sub-patch: the inside of its definition drawn as a patch, every edit an
 * operation that carries the definition. The scope ends by itself when its instance or its
 * definition is gone (an undo, another client).
 */
export function useCanvasScope(
  patch: Patch,
  catalog: Catalog,
  apply: (ops: Operation[], coalesceKey?: string) => void,
): CanvasView {
  const [entered, setEntered] = useState<Scope | null>(null);
  // A scope whose instance or definition is gone shows the patch again.
  const scope = entered !== null && scopeHolds(patch, entered) ? entered : null;

  const enter = useCallback((moduleId: string) => setEntered(scopeOf(patch, moduleId)), [patch]);
  const exit = useCallback(() => setEntered(null), []);
  const definition = scope ? patch.definitions?.[scope.definition] : undefined;

  return useMemo(() => {
    if (!scope || !definition) {
      const whole = patchCatalog(catalog, patch);
      return {
        scope: null,
        patch,
        catalog: whole,
        addable: {
          modules: whole.modules.filter((m) => m.type !== INLET && m.type !== OUTLET),
        },
        apply,
        enter,
        exit,
      };
    }
    const inner = innerCatalog(catalog);
    return {
      scope,
      patch: insideAsPatch(definition.patch),
      catalog: inner,
      addable: inner,
      apply: (ops, coalesceKey) => apply(scopedOps(ops, scope.definition), coalesceKey),
      enter,
      exit,
    };
  }, [scope, definition, patch, catalog, apply, enter, exit]);
}
