// The health of the audio in a word and a color, for the status dot of the bar, and the MIDI
// state in words for the audio panel.

import { say } from "@engine/locale";
import type { MidiState } from "../../input/hooks/use-midi-input";

/** The color of the status dot: off, running, running with a problem, failed. */
export type AudioTone = "idle" | "ok" | "warn" | "danger";

/** What the status dot says: its color and the words of its accessible name. */
export interface AudioStatus {
  tone: AudioTone;
  label: string;
}

/** The engine's state as the status needs it: running carries how many events were lost. */
export type EngineState = "idle" | "loading" | "error" | { lost: number };

/**
 * The status of the audio. Green only when it runs with at least one MIDI input connected:
 * without one the computer keyboard still plays, but the dot turns amber to say so.
 */
export function audioStatus(engine: EngineState, midi: MidiState): AudioStatus {
  if (engine === "idle") return { tone: "idle", label: say("off", "spento") };
  if (engine === "loading") return { tone: "idle", label: say("starting", "in avvio") };
  if (engine === "error") return { tone: "danger", label: say("error", "errore") };
  if (midi.status === "denied" || midi.status === "unsupported") {
    return {
      tone: "warn",
      label: say("running, MIDI not available", "in funzione, MIDI non disponibile"),
    };
  }
  if (engine.lost > 0)
    return { tone: "warn", label: say("running, events lost", "in funzione, eventi persi") };
  if (midi.status === "pending") {
    return {
      tone: "warn",
      label: say(
        "running, MIDI waiting for permission",
        "in funzione, MIDI in attesa del permesso",
      ),
    };
  }
  if (midi.devices.length === 0) {
    return {
      tone: "warn",
      label: say(
        "running, no MIDI keyboard connected",
        "in funzione, nessuna tastiera MIDI collegata",
      ),
    };
  }
  return { tone: "ok", label: say("running", "in funzione") };
}

/** The MIDI state in words, as the audio panel shows it. */
export function midiText(midi: MidiState): string {
  switch (midi.status) {
    case "pending":
      return say("waiting for permission", "in attesa del permesso");
    case "unsupported":
      return say(
        "not available in this browser: use Chrome",
        "non disponibile in questo browser: usa Chrome",
      );
    case "denied":
      return say("permission denied", "permesso negato");
    case "ready":
      return midi.devices.length === 0
        ? say("no MIDI keyboard connected", "nessuna tastiera MIDI collegata")
        : midi.devices.join(", ");
  }
}
