import { useEffect } from "react";
import { isTyping } from "../../input/hooks/use-computer-keyboard";
import { useStoredFlag } from "./use-stored-flag";

// Immersive mode: only devices and cables on the canvas, the rest on demand. It never asks for
// browser fullscreen. The I key toggles it, Esc leaves it (unless something open takes the Esc).
export function useImmersive(escapeLeaves: boolean) {
  const [immersive, setImmersive] = useStoredFlag("piezo.immersive", false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || isTyping(event.target)) return;
      if (event.code === "KeyI") setImmersive(!immersive);
      else if (event.key === "Escape" && immersive && escapeLeaves) setImmersive(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [immersive, escapeLeaves, setImmersive]);

  return { immersive, setImmersive };
}
