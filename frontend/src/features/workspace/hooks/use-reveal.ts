import { useEffect, useRef, useState } from "react";

// How close to an edge the pointer must come to reveal, and how far it may then wander.
const EDGE = 6;
const CORNER = 32;
const BAR_ZONE = 64;
const OVERVIEW_ZONE = { width: 260, height: 260 };
const HIDE_MS = 600;

/** The parts of the immersive chrome that the pointer has called up. */
export interface Revealed {
  bar: boolean;
  overview: boolean;
}

/**
 * The immersive view's chrome on demand: the pointer at the top edge calls up the menu bar, in
 * the bottom right corner the minimap and the legend. Each stays while the pointer is over it
 * (or while `holdBar` says so: a menu open, the focus in the bar) and goes away shortly after.
 */
export function useReveal(enabled: boolean, holdBar: boolean): Revealed {
  const [revealed, setRevealed] = useState<Revealed>({ bar: false, overview: false });
  const holdRef = useRef(holdBar);
  useEffect(() => {
    holdRef.current = holdBar;
  }, [holdBar]);

  useEffect(() => {
    if (!enabled) return;
    const timers: Partial<Record<keyof Revealed, ReturnType<typeof setTimeout>>> = {};
    const show = (part: keyof Revealed) => {
      clearTimeout(timers[part]);
      timers[part] = undefined;
      setRevealed((r) => (r[part] ? r : { ...r, [part]: true }));
    };
    const stay = (part: keyof Revealed) => {
      clearTimeout(timers[part]);
      timers[part] = undefined;
    };
    const hideSoon = (part: keyof Revealed) => {
      if (timers[part] !== undefined) return;
      timers[part] = setTimeout(() => {
        timers[part] = undefined;
        if (part === "bar" && holdRef.current) return;
        setRevealed((r) => (r[part] ? { ...r, [part]: false } : r));
      }, HIDE_MS);
    };
    const onMove = (event: PointerEvent) => {
      const { clientX: x, clientY: y } = event;
      const { innerWidth: w, innerHeight: h } = window;
      // Over the bar a pending hide is called off, but the bar does not come up from there.
      if (y <= EDGE) show("bar");
      else if (y > BAR_ZONE) hideSoon("bar");
      else stay("bar");
      if (x >= w - CORNER && y >= h - CORNER) show("overview");
      else if (x < w - OVERVIEW_ZONE.width || y < h - OVERVIEW_ZONE.height) hideSoon("overview");
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      clearTimeout(timers.bar);
      clearTimeout(timers.overview);
      setRevealed({ bar: false, overview: false });
    };
  }, [enabled]);

  return { bar: enabled && (revealed.bar || holdBar), overview: enabled && revealed.overview };
}
