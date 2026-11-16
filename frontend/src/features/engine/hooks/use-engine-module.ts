import { useEffect, useState } from "react";
import { loadEngineModule, type EngineModule } from "../../../audio/engine-module";

export type EngineModuleState =
  | { status: "loading" }
  | { status: "ready"; engine: EngineModule }
  | { status: "error"; message: string };

// Compiles engine.wasm once at startup; the canvas needs its catalog before any audio.
export function useEngineModule(): EngineModuleState {
  const [state, setState] = useState<EngineModuleState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadEngineModule()
      .then((engine) => !cancelled && setState({ status: "ready", engine }))
      .catch(
        (error: unknown) =>
          !cancelled &&
          setState({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          }),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
