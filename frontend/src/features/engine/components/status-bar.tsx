import { useEffect, useState } from "react";
import type { AudioEngine } from "../../../audio/audio-engine";
import type { MidiState } from "../../input/hooks/use-midi-input";
import { LevelMeter } from "./level-meter";

function midiLabel(midi: MidiState): string {
  switch (midi.status) {
    case "pending":
      return "MIDI: in attesa del permesso";
    case "unsupported":
      return "MIDI non disponibile in questo browser: usa Chrome";
    case "denied":
      return "MIDI: permesso negato";
    case "ready":
      return midi.devices.length === 0
        ? "MIDI: nessuna tastiera collegata"
        : `MIDI: ${midi.devices.join(", ")}`;
  }
}

// Latency, sample rate, MIDI devices and anything the audio thread had to drop.
export function StatusBar({ engine, midi }: { engine: AudioEngine; midi: MidiState }) {
  const [latency, setLatency] = useState(engine.latencyMs());
  const [problems, setProblems] = useState(engine.problems());

  useEffect(() => {
    const timer = setInterval(() => {
      setLatency(engine.latencyMs());
      setProblems(engine.problems());
    }, 500);
    return () => clearInterval(timer);
  }, [engine]);

  const lost = problems.dropped + problems.rejected;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-panel border border-panel-edge bg-panel px-4 py-3 text-sm">
      <span>
        Latenza <span className="font-mono text-signal tabular-nums">{latency.toFixed(1)} ms</span>
      </span>
      <span className="text-ink-muted">{(engine.sampleRate() / 1000).toFixed(1)} kHz</span>
      <span className={midi.status === "ready" ? "text-ink-muted" : "text-danger"}>
        {midiLabel(midi)}
      </span>
      {lost > 0 && <span className="text-danger">Eventi persi: {lost}</span>}
      <span className="ml-auto">
        <LevelMeter engine={engine} />
      </span>
    </div>
  );
}
