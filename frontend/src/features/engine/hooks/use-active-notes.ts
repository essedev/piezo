import { useMemo, useRef, useState } from "react";
import type { AudioEngine } from "../../../audio/audio-engine";

export interface NotePlayer {
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  allNotesOff(): void;
}

// Wraps the engine so every input source (MIDI, computer keyboard) shares one set of held
// notes. The player is stable per engine, so input listeners are not rebound on every note.
export function useActiveNotes(engine: AudioEngine | null) {
  const [active, setActive] = useState<ReadonlySet<number>>(new Set());
  const held = useRef(new Set<number>());

  const player = useMemo<NotePlayer>(() => {
    const publish = () => setActive(new Set(held.current));
    return {
      noteOn(note, velocity) {
        engine?.noteOn(note, velocity);
        held.current.add(note);
        publish();
      },
      noteOff(note) {
        engine?.noteOff(note);
        held.current.delete(note);
        publish();
      },
      allNotesOff() {
        for (const note of held.current) engine?.noteOff(note);
        held.current.clear();
        publish();
      },
    };
  }, [engine]);

  return { active, player };
}
