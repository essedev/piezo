import { useCallback, useMemo } from "react";
import type { AudioEngine } from "../../../audio/audio-engine";
import { useListeningSlot } from "../../engine/hooks/use-listening-slot";
import { ListeningContext } from "../hooks/listening";
import type { Playable } from "../lib/api";

/**
 * One render plays at a time, on the page's AudioContext: the audio engine starts if it is off
 * (the click on play is the gesture the browser wants), and the live patch is faded out while
 * the render plays.
 */
export function ListeningProvider({
  ensureEngine,
  children,
}: {
  ensureEngine: () => Promise<AudioEngine | null>;
  children: React.ReactNode;
}) {
  const { play: begin, stop, playing, position, error } = useListeningSlot(ensureEngine);

  const play = useCallback(
    (render: Playable, buffer: AudioBuffer) =>
      begin(render.id, (engine, onEnded) => engine.playBuffer(buffer, () => onEnded(null))),
    [begin],
  );

  const listening = useMemo(
    () => ({ playing, position: position ?? 0, play, stop, error }),
    [playing, position, play, stop, error],
  );
  return <ListeningContext value={listening}>{children}</ListeningContext>;
}
