import { useEffect, useState } from "react";
import { say } from "@engine/locale";
import type { NotePlayer } from "../../engine/hooks/use-active-notes";

export type MidiState =
  | { status: "unsupported" }
  | { status: "pending" }
  | { status: "denied"; message: string }
  | { status: "ready"; devices: string[] };

// Listens to every MIDI input, hot-plug included. Web MIDI exists only in Chrome.
export function useMidiInput(player: NotePlayer): MidiState {
  const [state, setState] = useState<MidiState>(() =>
    "requestMIDIAccess" in navigator ? { status: "pending" } : { status: "unsupported" },
  );

  useEffect(() => {
    if (!("requestMIDIAccess" in navigator)) return;
    let access: MIDIAccess | null = null;
    let cancelled = false;

    const onMessage = (event: MIDIMessageEvent) => {
      const data = event.data;
      if (!data || data.length < 3) return;
      const command = data[0] & 0xf0;
      if (command === 0x90 && data[2] > 0) player.noteOn(data[1], data[2] / 127);
      else if (command === 0x80 || command === 0x90) player.noteOff(data[1]);
    };
    const bind = () => {
      if (!access) return;
      const devices: string[] = [];
      access.inputs.forEach((input) => {
        input.onmidimessage = onMessage;
        if (input.state === "connected")
          devices.push(input.name ?? say("Unnamed device", "Dispositivo senza nome"));
      });
      setState({ status: "ready", devices });
    };

    navigator
      .requestMIDIAccess()
      .then((granted) => {
        if (cancelled) return;
        access = granted;
        access.onstatechange = bind;
        bind();
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "denied", message: String(error) });
      });

    return () => {
      cancelled = true;
      if (!access) return;
      access.onstatechange = null;
      access.inputs.forEach((input) => {
        input.onmidimessage = null;
      });
      player.allNotesOff();
    };
  }, [player]);

  return state;
}
