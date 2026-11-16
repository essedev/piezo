import { useCallback, useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { Position } from "@engine/patch";
import type { CanvasTarget } from "../../canvas/components/patch-canvas";

export interface OpenMenu {
  target: CanvasTarget;
  at: Position;
}

// What opens over the canvas: the context menu, the templates and connected clients menus and
// the study panel.
export function useOverlays() {
  const flow = useReactFlow();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [studying, setStudying] = useState<string | null>(null);
  const [templatesAt, setTemplatesAt] = useState<Position | null>(null);
  const [clientsAt, setClientsAt] = useState<Position | null>(null);

  // Esc closes the study panel first; menus handle their own Esc.
  useEffect(() => {
    if (studying === null || menu !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStudying(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studying, menu]);

  const openMenu = (target: CanvasTarget, at: Position) => setMenu({ target, at });
  const closeMenu = useCallback(() => setMenu(null), []);
  // The catalog menu at a screen point, adding there unless a canvas point is given.
  const openCatalog = (screen: Position, at?: Position) =>
    openMenu({ kind: "pane", flow: at ?? flow.screenToFlowPosition(screen) }, screen);

  return {
    menu,
    openMenu,
    closeMenu,
    openCatalog,
    studying,
    setStudying,
    templatesAt,
    openTemplates: setTemplatesAt,
    closeTemplates: () => setTemplatesAt(null),
    clientsAt,
    openClients: setClientsAt,
    closeClients: useCallback(() => setClientsAt(null), []),
    anyOpen: menu !== null || studying !== null || templatesAt !== null || clientsAt !== null,
  };
}
