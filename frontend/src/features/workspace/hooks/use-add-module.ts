import { useCallback, useRef } from "react";
import { useReactFlow } from "@xyflow/react";
import type { Catalog } from "@engine/piezo_engine";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { freeModuleId } from "../../patch/lib/operations";

/**
 * Adding a module without a pointer (from the palette): it lands in the middle of the visible
 * canvas. The ref goes on the element around the canvas, the one whose middle counts.
 */
export function useAddModule(session: PatchSession, catalog: Catalog) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const flow = useReactFlow();
  const { patch, apply } = session;

  const addModule = useCallback(
    (type: string) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      const point = flow.screenToFlowPosition({
        x: rect ? rect.left + rect.width / 2 : 0,
        y: rect ? rect.top + rect.height / 2 : 0,
      });
      // The module's top left corner, so that its body sits about on the middle.
      const position = { x: Math.round(point.x - 90), y: Math.round(point.y - 60) };
      apply([{ op: "add_module", id: freeModuleId(patch, catalog, type), type, position }]);
    },
    [flow, patch, apply, catalog],
  );

  return { canvasRef, addModule };
}
