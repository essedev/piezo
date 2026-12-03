import { createContext, useContext } from "react";
import type { Playable } from "../lib/api";

/** What is playing: which render, and where it is. */
export interface Listening {
  playing: string | null;
  position: number;
  play: (render: Playable, buffer: AudioBuffer) => Promise<void>;
  stop: () => void;
  // Set when the audio could not start: the user sees why.
  error: string | null;
}

export const ListeningContext = createContext<Listening | null>(null);

/** The shared player of the renders (components/listening-provider.tsx). */
export function useListening(): Listening {
  const listening = useContext(ListeningContext);
  if (!listening) throw new Error("useListening outside ListeningProvider");
  return listening;
}
