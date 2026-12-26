import { useEffect } from "react";
import { say } from "@engine/locale";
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

const commands = (): Row[] => [
  [label(SHORTCUTS.save), say("Save", "Salva")],
  [label(SHORTCUTS.saveAs), say("Save as", "Salva come")],
  [label(SHORTCUTS.home), say("Main menu", "Menu principale")],
  [label(SHORTCUTS.undo), say("Undo", "Annulla")],
  [label(SHORTCUTS.redo), say("Redo", "Ripeti")],
  [say("Del", "Canc"), say("Delete the selection", "Elimina la selezione")],
  ["I", say("Immersive view", "Vista immersiva")],
  ["F10", say("Go to the menu", "Vai al menu")],
  ["?", say("This panel", "Questo pannello")],
];

const playing = (octave: number): Row[] => [
  [
    "A W S E D F T G Y H U J K",
    say(
      `Play notes, from ${noteName((octave + 1) * 12)}`,
      `Suona le note, da ${noteName((octave + 1) * 12)}`,
    ),
  ],
  ["Z X", say("Octave down and up", "Ottava giù e su")],
  [
    say("Right button", "Tasto destro"),
    say("Menu of the module, the cable or the canvas", "Menu del modulo, del cavo o del canvas"),
  ],
  [
    say("Double-click on the canvas", "Doppio clic sul canvas"),
    say("Add a module", "Aggiungi un modulo"),
  ],
];

const immersiveRows = (): Row[] => [
  [say("Top edge", "Bordo in alto"), say("Show the menu", "Mostra il menu")],
  [
    say("Bottom right corner", "Angolo in basso a destra"),
    say("Show the minimap and the legend", "Mostra minimappa e legenda"),
  ],
  ["Esc", say("Back to the classic view", "Torna alla vista classica")],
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
        aria-label={say("Shortcuts and controls", "Scorciatoie e comandi")}
        className="panel-in pointer-events-auto grid max-h-full w-[min(44rem,100%)] gap-x-8 gap-y-5 overflow-y-auto rounded-block border border-line bg-panel/95 p-5 shadow-2xl shadow-black/60 backdrop-blur sm:grid-cols-2"
      >
        <header className="flex items-center justify-between sm:col-span-2">
          <h2 className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
            {say("Shortcuts and controls", "Scorciatoie e comandi")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
          >
            {say("Close", "Chiudi")}
          </button>
        </header>
        <Rows title={say("Commands", "Comandi")} rows={commands()} />
        <div className="flex flex-col gap-5">
          <Rows title={say("Playing and editing", "Suonare e modificare")} rows={playing(octave)} />
          {immersive && (
            <Rows title={say("Immersive view", "Vista immersiva")} rows={immersiveRows()} />
          )}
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
