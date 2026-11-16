import { StatusBar } from "../../engine/components/status-bar";
import type { AudioState } from "../../engine/hooks/use-audio-engine";
import type { MidiState } from "../../input/hooks/use-midi-input";
import { PrimaryButton } from "./chrome";

interface Props {
  audio: AudioState;
  midi: MidiState;
  start: () => void;
  stop: () => void;
}

export function AudioControls({ audio, midi, start, stop }: Props) {
  switch (audio.status) {
    case "idle":
      return <PrimaryButton onClick={start}>Avvia l'audio</PrimaryButton>;
    case "loading":
      return <span className="font-mono text-[11px] text-ink-muted">Avvio l'audio…</span>;
    case "error":
      return (
        <div className="flex items-center gap-3">
          <span className="max-w-md font-mono text-[11px] text-danger">{audio.message}</span>
          <PrimaryButton onClick={start}>Riprova</PrimaryButton>
        </div>
      );
    case "running":
      return (
        <div className="flex items-center gap-4">
          <StatusBar engine={audio.audio} midi={midi} />
          <button
            type="button"
            onClick={stop}
            className="flex cursor-pointer items-center gap-2 rounded-block border border-line-strong px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-ink uppercase hover:border-ink-muted"
          >
            <span className="size-2 bg-ink" aria-hidden />
            Ferma l'audio
          </button>
        </div>
      );
  }
}
