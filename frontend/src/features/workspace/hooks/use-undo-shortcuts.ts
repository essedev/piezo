import { useEffect } from "react";
import { isTyping } from "../../input/hooks/use-computer-keyboard";

// Cmd+Z undoes and Cmd+Shift+Z redoes, unless the focus is in a text field.
export function useUndoShortcuts(undo: () => void, redo: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.code !== "KeyZ" || isTyping(event.target)) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);
}
