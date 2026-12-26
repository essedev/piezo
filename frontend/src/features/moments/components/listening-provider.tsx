import { useCallback, useEffect, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { AudioEngine, BufferPlayback } from "../../../audio/audio-engine";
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
  const current = useRef<BufferPlayback | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => current.current?.stop(), []);

  const play = useCallback(
    async (render: Playable, buffer: AudioBuffer) => {
      current.current?.stop();
      const engine = await ensureEngine();
      if (!engine) return setError(say("the audio did not start", "l'audio non si è avviato"));
      setError(null);
      const playback = engine.playBuffer(buffer, () => {
        if (current.current !== playback) return;
        current.current = null;
        setPlaying(null);
        setPosition(0);
      });
      current.current = playback;
      setPlaying(render.id);
    },
    [ensureEngine],
  );

  useEffect(() => {
    if (playing === null) return;
    let frame = requestAnimationFrame(function tick() {
      setPosition(current.current?.position() ?? 0);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => () => current.current?.stop(), []);

  return (
    <ListeningContext value={{ playing, position, play, stop, error }}>{children}</ListeningContext>
  );
}
