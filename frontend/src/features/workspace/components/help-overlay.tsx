import { useEffect } from "react";
import { noteName } from "../../../lib/notes";
import { shortcutLabel, SHORTCUTS, type Shortcut } from "../lib/shortcuts";

interface Props {
  immersive: boolean;
  // The octave of the computer keyboard right now: A plays its Do.
  octave: number;
  onClose: () => void;
}

type Row = [keys: string, what: string];

const label = (s: Shortcut) => shortcutLabel(s);

const COMMANDS: Row[] = [
  [label(SHORTCUTS.save), "Salva"],
  [label(SHORTCUTS.saveAs), "Salva come"],
  [label(SHORTCUTS.home), "Menu principale"],
  [label(SHORTCUTS.undo), "Annulla"],
  [label(SHORTCUTS.redo), "Ripeti"],
  ["Canc", "Elimina la selezione"],
  ["I", "Vista immersiva"],
  ["F10", "Vai al menu"],
  ["?", "Questo pannello"],
];

const playing = (octave: number): Row[] => [
  ["A W S E D F T G Y H U J K", `Suona le note, da ${noteName((octave + 1) * 12)}`],
  ["Z X", "Ottava giù e su"],
  ["Tasto destro", "Menu del modulo, del cavo o del canvas"],
  ["Doppio clic sul canvas", "Aggiungi un modulo"],
];

const IMMERSIVE: Row[] = [
  ["Bordo in alto", "Mostra il menu"],
  ["Angolo in basso a destra", "Mostra minimappa e legenda"],
  ["Esc", "Torna alla vista classica"],
];

/** The shortcuts and commands, over the canvas; "?" or Esc closes it. */
export function HelpOverlay({ immersive, octave, onClose }: Props) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4">
      <section
        aria-label="Scorciatoie e comandi"
        className="panel-in pointer-events-auto grid max-h-full w-[min(44rem,100%)] gap-x-8 gap-y-5 overflow-y-auto rounded-block border border-line bg-panel/95 p-5 shadow-2xl shadow-black/60 backdrop-blur sm:grid-cols-2"
      >
        <header className="flex items-center justify-between sm:col-span-2">
          <h2 className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
            Scorciatoie e comandi
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
          >
            Chiudi
          </button>
        </header>
        <Rows title="Comandi" rows={COMMANDS} />
        <div className="flex flex-col gap-5">
          <Rows title="Suonare e modificare" rows={playing(octave)} />
          {immersive && <Rows title="Vista immersiva" rows={IMMERSIVE} />}
        </div>
      </section>
    </div>
  );
}

function Rows({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">{title}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]">
        {rows.map(([keys, what]) => (
          <div key={what} className="contents">
            <dt>
              <kbd className="font-mono text-[11px] text-ink">{keys}</kbd>
            </dt>
            <dd className="text-ink-muted">{what}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
