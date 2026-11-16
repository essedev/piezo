import { useCallback, useEffect, useRef, useState } from "react";
import type { PatchSpec } from "@engine/piezo_engine";
import { AudioEngine } from "../../../audio/audio-engine";

export type EngineState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "running"; engine: AudioEngine }
  | { status: "error"; message: string };

export function useAudioEngine(patch: PatchSpec) {
  const [state, setState] = useState<EngineState>({ status: "idle" });
  const engineRef = useRef<AudioEngine | null>(null);

  const start = useCallback(async () => {
    setState({ status: "loading" });
    await engineRef.current?.close();
    engineRef.current = null;
    try {
      const engine = await AudioEngine.start(patch);
      engineRef.current = engine;
      engine.onError((message) => setState({ status: "error", message }));
      setState({ status: "running", engine });
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [patch]);

  useEffect(
    () => () => {
      void engineRef.current?.close();
      engineRef.current = null;
    },
    [],
  );

  return { state, start };
}
