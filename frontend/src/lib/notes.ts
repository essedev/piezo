// Note names, as the page writes them: letters in English (C4), syllables in Italian (Do4).
// Middle C (MIDI 60) is C4.
import { say } from "@engine/locale";

const SYLLABLES: Record<string, string> = {
  C: "Do",
  D: "Re",
  E: "Mi",
  F: "Fa",
  G: "Sol",
  A: "La",
  B: "Si",
};
const LETTERS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** A note name of the backend (A3, C#4, B) as the page writes it. */
export function readNote(name: string): string {
  const match = /^([A-G])(#?)(-?\d+)?$/.exec(name);
  if (!match) return name;
  return say(name, `${SYLLABLES[match[1]]}${match[2]}${match[3] ?? ""}`);
}

/** A MIDI note by name, with its octave. */
export function noteName(note: number): string {
  return readNote(`${LETTERS[note % 12]}${Math.floor(note / 12) - 1}`);
}
