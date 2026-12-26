import { say } from "@engine/locale";
import type { AudioState } from "../../engine/hooks/use-audio-engine";

/** The audio as the main menu needs it: its state, and the way to start and stop it. */
export interface Listen {
  audio: AudioState;
  start: () => void;
  stop: () => void;
}

const BUTTON =
  "flex min-w-[7.5rem] cursor-pointer items-center justify-center gap-2 rounded-block border px-5 py-2 font-mono text-[12px] tracking-[0.08em] uppercase focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default";

/**
 * Listen to the open patch without going to the workspace: the same start as the bar's, inside
 * the click (the browser lets audio start only on a gesture). While it plays it offers to stop.
 */
export function ListenButton({ audio, start, stop }: Listen) {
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
              : undefined
          }
          onClick={start}
          className={`${BUTTON} border-line-strong text-ink hover:border-accent hover:text-accent`}
        >
          <svg aria-hidden viewBox="0 0 8 8" className="size-2 fill-accent">
            <path d="M1 0l7 4-7 4z" />
          </svg>
          {audio.status === "error" ? say("Try again", "Riprova") : say("Listen", "Ascolta")}
        </button>
      );
  }
}
