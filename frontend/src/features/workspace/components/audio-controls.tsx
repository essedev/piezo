import { say } from "@engine/locale";
import { useEngineHealth } from "../../engine/hooks/use-engine-health";
import type { AudioState } from "../../engine/hooks/use-audio-engine";
import { audioStatus } from "../../engine/lib/audio-status";
import type { MidiState } from "../../input/hooks/use-midi-input";
import { AudioStatus } from "./audio-status";

interface Props {
  audio: AudioState;
  midi: MidiState;
  start: () => void;
  stop: () => void;
  // False in the main menu, where the open patch's card starts and stops the audio.
  toggle?: boolean;
}

/** The audio in the bar: its status (with the details panel) and the start and stop toggle. */
export function AudioControls({ audio, midi, start, stop, toggle = true }: Props) {
  const engine = audio.status === "running" ? audio.audio : null;
  const health = useEngineHealth(engine);
  const status = audioStatus(
    audio.status === "running" ? { lost: health?.lost ?? 0 } : audio.status,
    midi,
  );
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <AudioStatus
        status={status}
        engine={engine}
        health={health}
        midi={midi}
        error={audio.status === "error" ? audio.message : null}
      />
      {toggle && <Toggle audio={audio} start={start} stop={stop} />}
    </div>
  );
}

const BUTTON =
  "flex h-7 min-w-[5.5rem] cursor-pointer items-center justify-center gap-2 rounded-block border px-2.5 font-mono text-[11px] tracking-[0.06em] uppercase disabled:cursor-default";

function Toggle({ audio, start, stop }: Omit<Props, "midi" | "toggle">) {
  switch (audio.status) {
    case "running":
      return (
        <button
          type="button"
          aria-label={say("Stop the audio", "Ferma l'audio")}
          onClick={stop}
          className={`${BUTTON} border-line-strong text-ink hover:border-ink-muted`}
        >
          <span aria-hidden className="size-2 bg-ink" />
          {say("Stop", "Ferma")}
        </button>
      );
    case "loading":
      return (
        <button type="button" disabled className={`${BUTTON} border-line text-ink-muted`}>
          {say("Starting…", "Avvio…")}
        </button>
      );
    default:
      return (
        <button
          type="button"
          aria-label={
            audio.status === "error"
              ? say("Try to start the audio again", "Riprova ad avviare l'audio")
              : say("Start the audio", "Avvia l'audio")
          }
          onClick={start}
          className={`${BUTTON} border-accent text-accent hover:bg-accent hover:text-surface`}
        >
          <svg aria-hidden viewBox="0 0 8 8" className="size-2 fill-current">
            <path d="M1 0l7 4-7 4z" />
          </svg>
          {audio.status === "error" ? say("Try again", "Riprova") : say("Start", "Avvia")}
        </button>
      );
  }
}
