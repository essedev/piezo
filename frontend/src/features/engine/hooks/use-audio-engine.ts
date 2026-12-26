import { useCallback, useEffect, useRef, useState } from "react";
import type { Patch } from "@engine/patch";
import { AudioEngine } from "../../../audio/audio-engine";
import type { EngineModule } from "../../../audio/engine-module";
import type { Glide } from "../../patch/lib/live-session";

export type AudioState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "running"; audio: AudioEngine }
  | { status: "error"; message: string };

// Audio starts on a user gesture with the patch of that moment, then follows every change; a
// scene recalled with a glide reaches the engine as a glide, once.
export function useAudioEngine(engine: EngineModule, patch: Patch, glide: Glide | null = null) {
  const [state, setState] = useState<AudioState>({ status: "idle" });
  const audioRef = useRef<AudioEngine | null>(null);
  // The start under way: whoever asks for the audio meanwhile gets that one, not a second.
  const startingRef = useRef<Promise<AudioEngine | null> | null>(null);
  const goneRef = useRef(false);
  const patchRef = useRef(patch);
  const glidedRef = useRef(glide?.seq ?? 0);

  useEffect(() => {
    patchRef.current = patch;
    const fresh = glide !== null && glide.seq !== glidedRef.current;
    if (glide) glidedRef.current = glide.seq;
    audioRef.current?.sync(patch, fresh ? glide.morphS : 0);
  }, [patch, glide]);

  // Fades out, then releases the audio device; start() brings it back with the current patch.
  const stop = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    audioRef.current = null;
    setState({ status: "idle" });
    await audio.fadeTo(0, 120);
    await audio.close();
  }, []);

  const open = useCallback(
    async (onlyToListen: boolean): Promise<AudioEngine | null> => {
      setState({ status: "loading" });
      await audioRef.current?.close();
      audioRef.current = null;
      try {
        // It gives back the audio it was asked for, never one started after it.
        const release = () => {
          if (audioRef.current === audio) void stop();
        };
        const audio: AudioEngine = await AudioEngine.start(
          engine,
          patchRef.current,
          onlyToListen ? release : null,
        );
        if (goneRef.current) {
          await audio.close();
          return null;
        }
        audio.sync(patchRef.current); // the patch may have changed while starting
        audio.onError((message) => setState({ status: "error", message }));
        audioRef.current = audio;
        setState({ status: "running", audio });
        return audio;
      } catch (error) {
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
    },
    [engine, stop],
  );

  const openOnce = useCallback(
    (onlyToListen: boolean) => {
      startingRef.current ??= open(onlyToListen).finally(() => {
        startingRef.current = null;
      });
      return startingRef.current;
    },
    [open],
  );

  // Resolves to the running engine, or null when it could not start.
  const start = useCallback(async () => {
    const audio = await openOnce(false);
    // The start it joined may have been one only to listen.
    audio?.keep();
    return audio;
  }, [openOnce]);

  // The engine to play a song or a render on: the running one, or one started only for that,
  // which stops by itself when the song or the render ends.
  const ensure = useCallback(
    () => (audioRef.current ? Promise.resolve(audioRef.current) : openOnce(true)),
    [openOnce],
  );

  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
      void audioRef.current?.close();
      audioRef.current = null;
    };
  }, []);

  return { state, start, stop, ensure };
}
