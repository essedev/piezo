import { useEffect, useRef } from "react";
import { isTyping } from "../../input/hooks/use-computer-keyboard";
import { matchesShortcut, type Shortcut } from "../lib/shortcuts";

/** A shortcut and what it runs; a disabled binding lets the key through. */
export interface Binding {
  shortcut: Shortcut;
  run: () => void;
  enabled?: boolean;
}

// The workspace's keyboard shortcuts, on the window. Nothing fires while the focus is in a text
// field, which keeps its own Cmd+Z; a held key repeats only the Cmd shortcuts (undo, redo).
export function useShortcuts(bindings: Binding[]) {
  // The latest bindings, read by one listener that never needs to be replaced.
  const ref = useRef(bindings);
  useEffect(() => {
    ref.current = bindings;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTyping(event.target)) return;
      const hit = ref.current.find(
        (b) => b.enabled !== false && matchesShortcut(event, b.shortcut),
      );
      if (!hit || (event.repeat && !hit.shortcut.mod)) return;
      event.preventDefault();
      hit.run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
