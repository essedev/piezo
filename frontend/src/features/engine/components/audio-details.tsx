import { say } from "@engine/locale";
import type { AudioEngine } from "../../../audio/audio-engine";
import type { MidiState } from "../../input/hooks/use-midi-input";
import type { EngineHealth } from "../hooks/use-engine-health";
import { midiText } from "../lib/audio-status";
import { LevelMeter } from "./level-meter";

interface Props {
  // The running engine, null while the audio is off.
  engine: AudioEngine | null;
  health: EngineHealth | null;
  midi: MidiState;
  // Why the audio stopped or did not start.
  error: string | null;
}

/** The content of the audio panel: latency, sample rate, MIDI, the level and any problem. */
export function AudioDetails({ engine, health, midi, error }: Props) {
  const midiOk = midi.status === "ready" || midi.status === "pending";
  return (
    <div className="flex flex-col gap-3">
      {error && <p className="font-mono text-[11px] break-words text-danger">{error}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono text-[11px]">
        {engine && health ? (
          <>
            <Row term={say("Latency", "Latenza")}>
              <span className="text-ink tabular-nums">{health.latencyMs.toFixed(1)} ms</span>
            </Row>
            <Row term={say("Sample rate", "Frequenza")}>
              <span className="text-ink">{(engine.sampleRate() / 1000).toFixed(1)} kHz</span>
            </Row>
          </>
        ) : (
          <Row term="Audio">{error ? say("stopped", "fermo") : say("off", "spento")}</Row>
        )}
        <Row term="MIDI">
          <span className={midiOk ? "text-ink" : "text-danger"}>{midiText(midi)}</span>
        </Row>
        {health && health.lost > 0 && (
          <Row term={say("Lost events", "Eventi persi")}>
            <span className="text-danger tabular-nums">{health.lost}</span>
          </Row>
        )}
      </dl>
      {engine && <LevelMeter engine={engine} />}
      {midi.status === "ready" && midi.devices.length === 0 && (
        <p className="text-[11.5px] text-ink-faint">
          {say(
            "Without a MIDI keyboard, play the computer keyboard.",
            "Senza tastiera MIDI suona la tastiera del computer.",
          )}
        </p>
      )}
    </div>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-ink-faint">{term}</dt>
      <dd className="min-w-0 break-words text-ink-muted">{children}</dd>
    </>
  );
}
