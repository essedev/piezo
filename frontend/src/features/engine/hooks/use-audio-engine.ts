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
    async (release: (() => void) | null): Promise<AudioEngine | null> => {
      setState({ status: "loading" });
      await audioRef.current?.close();
      audioRef.current = null;
      try {
        const audio = await AudioEngine.start(engine, patchRef.current, release);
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
    [engine],
  );

  // Resolves to the running engine, or null when it could not start.
  const start = useCallback(() => open(null), [open]);

  // The engine to play a song or a render on: the running one, or one started only for that,
  // which stops by itself when the song or the render ends.
  const ensure = useCallback(
    () => (audioRef.current ? Promise.resolve(audioRef.current) : open(() => void stop())),
    [open, stop],
  );

  useEffect(
    () => () => {
      void audioRef.current?.close();
      audioRef.current = null;
    },
    [],
  );

  return { state, start, stop, ensure };
}
