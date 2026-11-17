import { useCallback, useEffect, useRef, useState } from "react";
import type { Patch } from "@engine/patch";
import { AudioEngine } from "../../../audio/audio-engine";
import type { EngineModule } from "../../../audio/engine-module";

export type AudioState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "running"; audio: AudioEngine }
  | { status: "error"; message: string };

// Audio starts on a user gesture with the patch of that moment, then follows every change.
export function useAudioEngine(engine: EngineModule, patch: Patch) {
  const [state, setState] = useState<AudioState>({ status: "idle" });
  const audioRef = useRef<AudioEngine | null>(null);
  const patchRef = useRef(patch);

  useEffect(() => {
    patchRef.current = patch;
    audioRef.current?.sync(patch);
  }, [patch]);

  // Resolves to the running engine, or null when it could not start.
  const start = useCallback(async (): Promise<AudioEngine | null> => {
    setState({ status: "loading" });
    await audioRef.current?.close();
    audioRef.current = null;
    try {
      const audio = await AudioEngine.start(engine, patchRef.current);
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
  }, [engine]);

  // Fades out, then releases the audio device; start() brings it back with the current patch.
  const stop = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    audioRef.current = null;
    setState({ status: "idle" });
    await audio.fadeTo(0, 120);
    await audio.close();
  }, []);

  useEffect(
    () => () => {
      void audioRef.current?.close();
      audioRef.current = null;
    },
    [],
  );

  return { state, start, stop };
}
