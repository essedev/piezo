import { useEffect } from "react";

// Held notes change at every key press: a short wait sends one message for a chord.
const NOTES_DEBOUNCE_MS = 60;

// Tells the server whether this page's audio runs and which notes are held, on every change:
// MCP clients read it (docs/features/live-session.md #Presence). The audio state goes at once.
export function usePresence(
  send: (audio: boolean, notes: number[]) => void,
  audio: boolean,
  active: ReadonlySet<number>,
) {
  const notes = [...active].sort((a, b) => a - b).join(",");
  useEffect(() => {
    const held = notes === "" ? [] : notes.split(",").map(Number);
    const timer = setTimeout(
      () => send(audio, audio ? held : []),
      held.length > 0 ? NOTES_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [send, audio, notes]);
}
