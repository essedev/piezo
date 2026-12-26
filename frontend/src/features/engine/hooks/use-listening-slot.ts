// What plays on the page's engine in place of the live patch (a song, a render): one at a time.
// Starting the audio, or fetching a render, takes a moment in which the user may ask for something
// else or leave: only the last thing asked for ever sounds.
import { useCallback, useEffect, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { AudioEngine, Playback } from "../../../audio/audio-engine";
import { errorMessage } from "../../../lib/api-client";

/** What a thing to play is told: how to say that it ended, and whether it is still wanted. */
export interface Turn {
  onEnded: (error: string | null) => void;
  wanted: () => boolean;
}

/** Puts something in play on the engine; null when it is no longer wanted once ready. */
export type Begin = (engine: AudioEngine, turn: Turn) => Playback | null | Promise<Playback | null>;

/** What plays, or is getting ready to, by key; and the ways to change it. */
export interface ListeningSlot {
  playing: string | null;
  starting: string | null;
  position: number;
  // Why the last thing asked for did not play.
  error: { key: string; message: string } | null;
  play: (key: string, begin: Begin) => Promise<void>;
  // Without a key whatever plays; with one, only that: for who leaves with what it had asked for.
  stop: (key?: string) => void;
}

interface Asked {
  key: string;
  playback: Playback | null;
  // Gives up the audio it keeps on while it gets ready.
  letGo: () => void;
}

export function useListeningSlot(ensureEngine: () => Promise<AudioEngine | null>): ListeningSlot {
  const asked = useRef<Asked | null>(null);
  // The key of what is asked for, and whether it sounds already.
  const [shown, setShown] = useState<{ key: string; sounding: boolean } | null>(null);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState<ListeningSlot["error"]>(null);

  const stop = useCallback((key?: string) => {
    const last = asked.current;
    if (key !== undefined && last?.key !== key) return;
    asked.current = null;
    last?.playback?.stop();
    last?.letGo();
    setShown(null);
    setPosition(0);
  }, []);

  const play = useCallback(
    async (key: string, begin: Begin) => {
      stop();
      const mine: Asked = { key, playback: null, letGo: () => {} };
      asked.current = mine;
      setError(null);
      setShown({ key, sounding: false });
      const over = (failure: string | null) => {
        if (asked.current !== mine) return;
        asked.current = null;
        setShown(null);
        setPosition(0);
        if (failure) setError({ key, message: failure });
      };
      try {
        const engine = await ensureEngine();
        if (!engine) return over(say("the audio did not start", "l'audio non si è avviato"));
        mine.letGo = engine.hold();
        const wanted = () => asked.current === mine && !engine.off;
        const playback = wanted() ? await begin(engine, { onEnded: over, wanted }) : null;
        if (!playback || !wanted()) {
          // Stopped or replaced while it was getting ready, or the audio went off, or over already.
          playback?.stop();
          return over(null);
        }
        mine.playback = playback;
        setShown({ key, sounding: true });
      } catch (failure) {
        over(errorMessage(failure));
      } finally {
        mine.letGo();
      }
    },
    [ensureEngine, stop],
  );

  const sounding = shown?.sounding ?? false;
  useEffect(() => {
    if (!sounding) return;
    let frame = requestAnimationFrame(function tick() {
      setPosition(asked.current?.playback?.position() ?? 0);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [sounding]);

  // Leaving the page stops it, also while it is getting ready.
  useEffect(() => () => stop(), [stop]);

  return {
    playing: shown?.sounding ? shown.key : null,
    starting: shown && !shown.sounding ? shown.key : null,
    position,
    error,
    play,
    stop,
  };
}
