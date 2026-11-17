import { useCallback, useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { Position } from "@engine/patch";
import type { CanvasTarget } from "../../canvas/components/patch-canvas";

export interface OpenMenu {
  target: CanvasTarget;
  at: Position;
}

// What opens over the canvas: the context menu, the connected clients menu and the study panel.
export function useOverlays() {
  const flow = useReactFlow();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  // The module Studio was opened from ("" for none), a page asked by name (the guide from the
  // Aiuto menu), and a number per request: asking for the same page again still brings it back.
  const [study, setStudy] = useState<{ module: string; page: string | null; seq: number } | null>(
    null,
  );
  const studying = study?.module ?? null;
  const setStudying = useCallback(
    (module: string | null) =>
      setStudy((s) => (module === null ? null : { module, page: null, seq: (s?.seq ?? 0) + 1 })),
    [],
  );
  const openStudyPage = useCallback(
    (page: string) => setStudy((s) => ({ module: "", page, seq: (s?.seq ?? 0) + 1 })),
    [],
  );
  const [clientsAt, setClientsAt] = useState<Position | null>(null);

  // Esc closes the study panel first; menus handle their own Esc.
  useEffect(() => {
    if (studying === null || menu !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStudying(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studying, menu, setStudying]);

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
    studySeq: study?.seq ?? 0,
    studyPage: study?.page ?? null,
    setStudying,
    openStudyPage,
    clientsAt,
    openClients: setClientsAt,
    closeClients: useCallback(() => setClientsAt(null), []),
    anyOpen: menu !== null || studying !== null || clientsAt !== null,
  };
}
