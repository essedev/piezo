import { useEffect, useState } from "react";
import type { NotePlayer } from "../../engine/hooks/use-active-notes";

// Two rows like a piano: white keys on A S D F G H J K L, black keys on W E T Y U O P.
const KEY_OFFSETS: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
};
const VELOCITY = 0.8;
const MIN_OCTAVE = 1;
const MAX_OCTAVE = 7;

export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target instanceof HTMLInputElement
    ? !["range", "checkbox", "button"].includes(target.type)
    : target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

// Plays the computer keyboard; Z and X move the octave. Notes stop when the window loses focus.
export function useComputerKeyboard(player: NotePlayer) {
  const [octave, setOctave] = useState(4);

  useEffect(() => {
    const held = new Map<string, number>();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      if (event.code === "KeyZ") setOctave((o) => Math.max(MIN_OCTAVE, o - 1));
      if (event.code === "KeyX") setOctave((o) => Math.min(MAX_OCTAVE, o + 1));
      const offset = KEY_OFFSETS[event.code];
      if (offset === undefined || held.has(event.code)) return;
      event.preventDefault();
      const note = (octave + 1) * 12 + offset;
      held.set(event.code, note);
      player.noteOn(note, VELOCITY);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const note = held.get(event.code);
      if (note === undefined) return;
      held.delete(event.code);
      player.noteOff(note);
    };
    const releaseAll = () => {
      for (const note of held.values()) player.noteOff(note);
      held.clear();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseAll);
      releaseAll();
    };
  }, [octave, player]);

  return { octave };
}
