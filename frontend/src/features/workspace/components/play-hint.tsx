import { say } from "@engine/locale";
import { noteName } from "../../../lib/notes";
import { useStoredFlag } from "../hooks/use-stored-flag";

interface Props {
  // A keyboard module is on the canvas and the audio is on: the moment the hint helps.
  relevant: boolean;
  octave: number;
}

/**
 * How to play from the computer keyboard, as one small line at the bottom of the canvas, only
 * when it is relevant. Closed once, it stays closed in this browser: "?" has everything.
 */
export function PlayHint({ relevant, octave }: Props) {
  const [dismissed, setDismissed] = useStoredFlag("piezo.play-hint-dismissed", false);
  if (!relevant || dismissed) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-4">
      <p
        aria-label={say("How to play", "Come suonare")}
        className="panel-in pointer-events-auto flex items-center gap-3 rounded-block bg-surface/80 py-1 pr-1 pl-3 font-mono text-[11px] text-ink-muted backdrop-blur-sm"
      >
        <span>
          {say("Play with", "Suona con")} <Key>A</Key>…<Key>K</Key> {say("from", "da")}{" "}
          {noteName((octave + 1) * 12)}
          {say(", octave with", ", ottava con")} <Key>Z</Key> <Key>X</Key> · <Key>?</Key>{" "}
          {say("for all the controls", "per tutti i comandi")}
        </span>
        <button
          type="button"
          aria-label={say("Hide the hint", "Nascondi il suggerimento")}
          title={say("Hide the hint", "Nascondi il suggerimento")}
          onClick={() => setDismissed(true)}
          className="cursor-pointer rounded-block px-1.5 text-sm leading-5 text-ink-faint hover:bg-panel-head hover:text-ink"
        >
          ×
        </button>
      </p>
    </div>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="text-ink">{children}</kbd>;
}
