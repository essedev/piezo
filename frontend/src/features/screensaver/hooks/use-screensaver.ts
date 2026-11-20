import { useEffect, useRef, useState } from "react";

/** How long the pointer must rest before the screensaver starts. */
export const IDLE_MS = 60_000;

// Whether the screensaver shows: armed (on in the menu, immersive view, audio running), it
// starts after IDLE_MS without the pointer moving, clicking or scrolling, and any of those or
// Esc ends it. Notes from the keyboard or MIDI neither start nor end it: the scenes follow them.
// Esc while it shows only ends it, it does not also leave the immersive view.
export function useScreensaver(armed: boolean): boolean {
  const [active, setActive] = useState(false);
  const showing = useRef(false);

  useEffect(() => {
    if (!armed) return;
    const show = (on: boolean) => {
      showing.current = on;
      setActive(on);
    };
    let timer = window.setTimeout(() => show(true), IDLE_MS);
    const wake = () => {
      if (showing.current) show(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => show(true), IDLE_MS);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !showing.current) return;
      event.stopImmediatePropagation();
      wake();
    };
    const events = ["pointermove", "pointerdown", "wheel"] as const;
    for (const e of events) window.addEventListener(e, wake, { capture: true, passive: true });
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, wake, { capture: true });
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      show(false);
    };
  }, [armed]);

  return armed && active;
}
