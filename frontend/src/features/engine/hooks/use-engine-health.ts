import { useEffect, useState } from "react";
import type { AudioEngine } from "../../../audio/audio-engine";

export interface EngineHealth {
  latencyMs: number;
  // Events the audio thread had to drop or refuse.
  lost: number;
}

function read(engine: AudioEngine): EngineHealth {
  const problems = engine.problems();
  return { latencyMs: engine.latencyMs(), lost: problems.dropped + problems.rejected };
}

/** Latency and lost events of a running engine, read twice a second; null while it is off. */
export function useEngineHealth(engine: AudioEngine | null): EngineHealth | null {
  const [sample, setSample] = useState<{ engine: AudioEngine; health: EngineHealth } | null>(null);

  useEffect(() => {
    if (!engine) return;
    const timer = setInterval(() => setSample({ engine, health: read(engine) }), 500);
    return () => clearInterval(timer);
  }, [engine]);

  if (!engine) return null;
  // Until the first tick for this engine, a fresh reading: never the previous engine's numbers.
  return sample?.engine === engine ? sample.health : read(engine);
}
