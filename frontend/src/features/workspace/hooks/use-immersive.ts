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

// Immersive mode: the canvas fills the screen (browser fullscreen when allowed) and the
// controls float over it. The I key toggles it; leaving fullscreen with Esc leaves it too.
export function useImmersive() {
  const [immersive, setImmersive] = useState(stored);

  const set = useCallback((on: boolean) => {
    setImmersive(on);
    try {
      localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      // Not remembered across reloads: the mode itself still works.
    }
    if (on && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        // Fullscreen refused (no gesture, iframe): immersive mode works inside the window.
      });
    } else if (!on && document.fullscreenElement) {
      void document.exitFullscreen();
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "KeyI" || event.repeat || event.metaKey || event.ctrlKey) return;
      if (isTyping(event.target)) return;
      set(!immersive);
    };
    const onFullscreen = () => {
      if (!document.fullscreenElement && immersive) set(false);
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [immersive, set]);

  return { immersive, setImmersive: set };
}
