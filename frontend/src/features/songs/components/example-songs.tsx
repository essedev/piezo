import { useState } from "react";
import { read, say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import { formatNumber } from "../../../lib/locale";
import { SectionNote } from "../../home/components/section";
import { useCopyExample, useExampleSongs } from "../hooks/use-song";

const USES: Record<string, () => string> = {
  video: () => say("for a video", "per un video"),
  loop: () => say("seamless loop", "in loop continuo"),
};

/** The songs piezo comes with: one opens as a copy of the user's own, to play and change. */
export function ExampleSongs({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useExampleSongs();
  const copy = useCopyExample();
  const [failed, setFailed] = useState<string | null>(null);
  const open = (id: string) => {
    setFailed(null);
    copy.mutate(id, {
      onSuccess: (made) => onOpen(made.id),
      onError: (error) => setFailed(errorMessage(error)),
    });
  };
  if (query.isPending || (query.data && query.data.length === 0)) return null;
  return (
    <div className="border-t border-line">
      <h3 className="px-4 pt-3 text-[12px] text-ink-muted">
        {say(
          "Examples to hear and change: opening one makes a copy of your own",
          "Esempi da sentire e da cambiare: aprirne uno ne crea una copia tua",
        )}
      </h3>
      {query.isError && (
        <SectionNote error>
          {say("Examples not available:", "Esempi non disponibili:")} {errorMessage(query.error)}.
        </SectionNote>
      )}
      {failed && (
        <SectionNote error>
          {say("Example not copied:", "Esempio non copiato:")} {failed}.
        </SectionNote>
      )}
      {query.data && (
        <ul
          aria-label={say("Example songs", "Brani di esempio")}
          className="grid gap-x-2 px-2 py-2 sm:grid-cols-2"
        >
          {query.data.map((song) => (
            <li key={song.id}>
              <button
                type="button"
                onClick={() => open(song.id)}
                disabled={copy.isPending}
                aria-label={say(`Open the example ${song.title}`, `Apri l'esempio ${song.title}`)}
                className="flex h-full w-full cursor-pointer flex-col gap-0.5 rounded-block px-2 py-2 text-left hover:bg-panel-head/60 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent disabled:cursor-default"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[13.5px] text-ink">{song.title}</span>
                  <span className="shrink-0 text-[11.5px] text-ink-faint">
                    {formatNumber(song.duration_s, { maximumFractionDigits: 0 })} s ·{" "}
                    {USES[song.use]?.() ?? song.use}
                  </span>
                </span>
                <span className="text-[12px] leading-relaxed text-ink-muted">
                  {read(song.description)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
