import { noteName } from "../../../lib/notes";

// How to play and edit, with the notes held right now.
export function Hints({ octave, active }: { octave: number; active: ReadonlySet<number> }) {
  return (
    <p className="flex flex-wrap items-center gap-x-5 font-mono text-[10.5px] text-ink-faint">
      <span>
        Suona con <Keys>A W S E D F T G Y H U J K</Keys>, ottava con <Keys>Z</Keys> <Keys>X</Keys>{" "}
        (da {noteName((octave + 1) * 12)})
      </span>
      <span>
        Tasto destro per il menu, doppio clic sul canvas per aggiungere, Canc per eliminare
      </span>
      <span className="text-accent" role="status" aria-label="Note suonate">
        {[...active]
          .sort((a, b) => a - b)
          .map(noteName)
          .join(" ")}
      </span>
    </p>
  );
}

function Keys({ children }: { children: React.ReactNode }) {
  return <kbd className="text-ink-muted">{children}</kbd>;
}
