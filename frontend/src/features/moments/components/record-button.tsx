import { say } from "@engine/locale";
import { formatClock } from "../lib/recorder";
import type { MomentRecorderState } from "../hooks/use-recorder";

interface Props {
  recorder: MomentRecorderState;
  // Starts recording, switching the audio on if it is off (the click is the gesture it needs).
  onRecord: () => void;
  // Whether the patch has a keyboard to play: without one there is nothing to record but what
  // the patch does by itself, and the button captures a few seconds of it instead.
  playable: boolean;
}

const BUTTON =
  "flex shrink-0 cursor-pointer items-center gap-2 rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] uppercase focus-visible:outline-1 focus-visible:outline-accent";

/** "Registra" in the bar: a LED, then the running time and the way to stop. */
export function RecordButton({ recorder, onRecord, playable }: Props) {
  if (recorder.recording) {
    return (
      <button
        type="button"
        onClick={recorder.stop}
        aria-label={say("Stop recording", "Ferma la registrazione")}
        className={`${BUTTON} bg-panel-head text-ink hover:text-ink`}
      >
        <span aria-hidden className="rec-led rec-led-on size-2" />
        <span
          role="timer"
          aria-label={say("Recording length", "Durata della registrazione")}
          className="tabular-nums"
        >
          {formatClock(recorder.elapsed)}
        </span>
        <span className="max-lg:sr-only">{say("Stop", "Ferma")}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={playable ? onRecord : recorder.capture}
      title={
        playable
          ? say(
              "Record what you play on the keyboard: it becomes a moment",
              "Registra quello che suoni sulla tastiera: diventa un momento",
            )
          : say(
              "The patch has no keyboard: capture a few seconds of what it does on its own",
              "La patch non ha una tastiera: cattura qualche secondo di quello che fa da sola",
            )
      }
      className={`${BUTTON} text-ink-muted hover:bg-panel-head hover:text-ink`}
    >
      <span aria-hidden className="rec-led size-2" />
      {playable ? say("Record", "Registra") : say("Capture", "Cattura")}
    </button>
  );
}
