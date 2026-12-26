import { createContext, useContext, useEffect } from "react";
import type { ListeningSlot } from "../../engine/hooks/use-listening-slot";

export const ListeningContext = createContext<ListeningSlot | null>(null);

/** What plays in the page instead of the live patch (components/listening-provider.tsx). */
export function useListening(): ListeningSlot {
  const listening = useContext(ListeningContext);
  if (!listening) throw new Error("useListening outside ListeningProvider");
  return listening;
}

/** The same, for who plays one thing: leaving stops it, also while it is getting ready. */
export function useListeningTo(key: string) {
  const { playing, starting, position, error, play, stop } = useListening();
  useEffect(() => () => stop(key), [stop, key]);
  return {
    playing: playing === key,
    starting: starting === key,
    position: playing === key ? position : 0,
    error: error?.key === key ? error.message : null,
    play: (begin: Parameters<ListeningSlot["play"]>[1]) => play(key, begin),
    stop: () => stop(key),
  };
}
