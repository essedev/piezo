// What plays on the page's engine in place of the live patch (a song, a render): one at a time.
// Starting the audio and the worklet takes a moment, in which the user may ask for something else
// or leave: only the last thing asked for ever sounds.
import { useCallback, useEffect, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { AudioEngine, Playback } from "../../../audio/audio-engine";
import { errorMessage } from "../../../lib/api-client";

/** Puts something in play on the engine; `onEnded` runs when it ends, with what went wrong. */
export type Begin = (
  engine: AudioEngine,
  onEnded: (error: string | null) => void,
) => Playback | Promise<Playback>;

interface Asked {
  key: string;
  playback: Playback | null;
}

export function useListeningSlot(ensureEngine: () => Promise<AudioEngine | null>) {
  const asked = useRef<Asked | null>(null);
  // The key of what is asked for, and whether it sounds already.
  const [shown, setShown] = useState<{ key: string; sounding: boolean } | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    const last = asked.current;
    asked.current = null;
    last?.playback?.stop();
    setShown(null);
    setPosition(null);
  }, []);

  const play = useCallback(
    async (key: string, begin: Begin) => {
      stop();
      const mine: Asked = { key, playback: null };
      asked.current = mine;
      setError(null);
      setShown({ key, sounding: false });
      const over = (failure: string | null) => {
        if (asked.current !== mine) return;
        asked.current = null;
        setShown(null);
        setPosition(null);
        if (failure) setError(failure);
      };
      try {
        const engine = await ensureEngine();
        if (!engine) return over(say("the audio did not start", "l'audio non si è avviato"));
        if (asked.current !== mine) return engine.settle();
        const playback = await begin(engine, over);
        // Stopped or replaced while it was getting ready, or over already.
        if (asked.current !== mine) return playback.stop();
        mine.playback = playback;
        setShown({ key, sounding: true });
      } catch (failure) {
        over(errorMessage(failure));
      }
    },
    [ensureEngine, stop],
  );

  const sounding = shown?.sounding ?? false;
  useEffect(() => {
    if (!sounding) return;
    let frame = requestAnimationFrame(function tick() {
      setPosition(asked.current?.playback?.position() ?? null);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [sounding]);

  // Leaving the page stops it, also while it is getting ready.
  useEffect(() => stop, [stop]);

  return {
    playing: shown?.sounding ? shown.key : null,
    starting: shown !== null && !shown.sounding,
    position,
    error,
    play,
    stop,
  };
}
