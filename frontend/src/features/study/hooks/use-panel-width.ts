import { useCallback, useEffect, useRef, useState } from "react";
import { say } from "@engine/locale";

const KEY = "piezo.study.width";
const DEFAULT = 460;
const MIN = 360;
const MAX = 720;
const STEP = 24;

// Never more than about half the window: the canvas stays the main thing on screen.
const ceiling = () => Math.max(MIN, Math.min(MAX, Math.round(window.innerWidth * 0.5)));

function read(): number {
  try {
    const stored = Number(localStorage.getItem(KEY));
    return Number.isFinite(stored) && stored >= MIN ? stored : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function store(width: number) {
  try {
    localStorage.setItem(KEY, String(Math.round(width)));
  } catch {
    // Not remembered across reloads: the panel still resizes.
  }
}

/**
 * The width of the Studio panel, set by dragging its left edge or with the arrow keys on it,
 * remembered in this browser and kept within the window.
 */
export function usePanelWidth() {
  const [wanted, setWanted] = useState(read);
  const [limit, setLimit] = useState(ceiling);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const width = Math.min(Math.max(wanted, MIN), limit);

  useEffect(() => {
    const onResize = () => setLimit(ceiling());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const set = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(next, MIN), limit);
      setWanted(clamped);
      store(clamped);
    },
    [limit],
  );

  const handle = {
    role: "separator",
    "aria-orientation": "vertical" as const,
    "aria-label": say("Studio width", "Larghezza di Studio"),
    "aria-valuemin": MIN,
    "aria-valuemax": limit,
    "aria-valuenow": width,
    tabIndex: 0,
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, width };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      // The handle is on the left edge: moving left widens the panel.
      if (drag.current) set(drag.current.width + drag.current.x - event.clientX);
    },
    onPointerUp: () => {
      drag.current = null;
    },
    onDoubleClick: () => set(DEFAULT),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === "ArrowLeft") set(width + STEP);
      else if (event.key === "ArrowRight") set(width - STEP);
      else return;
      event.preventDefault();
      event.stopPropagation();
    },
  };

  return { width, handle };
}
