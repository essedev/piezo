import { useCallback, useEffect, useState } from "react";
import { isTyping } from "../../input/hooks/use-computer-keyboard";

const KEY = "piezo.immersive";

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

// Immersive mode: the canvas fills the window and the controls float over it. It never asks
// for browser fullscreen. The I key toggles it, Esc leaves it (unless a menu is open).
export function useImmersive(escapeLeaves: boolean) {
  const [immersive, setImmersive] = useState(stored);

  const set = useCallback((on: boolean) => {
    setImmersive(on);
    try {
      localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      // Not remembered across reloads: the mode itself still works.
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || isTyping(event.target)) return;
      if (event.code === "KeyI") set(!immersive);
      else if (event.key === "Escape" && immersive && escapeLeaves) set(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [immersive, escapeLeaves, set]);

  return { immersive, setImmersive: set };
}
