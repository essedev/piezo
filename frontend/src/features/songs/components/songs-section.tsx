import { useState } from "react";
import { errorMessage } from "../../../lib/api-client";
import { Section, SectionNote } from "../../home/components/section";
import { formatModified } from "../../home/lib/dates";
import { useCreateSong, useSongs } from "../hooks/use-song";

const seconds = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });

/** "Brani": the user's songs, to open and write, and a new one to start. */
export function SongsSection({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useSongs();
  const create = useCreateSong();
  const [failed, setFailed] = useState<string | null>(null);
  const songs = query.data;
  const start = () => {
    setFailed(null);
    const title = `Brano ${(songs?.length ?? 0) + 1}`;
    create.mutate(title, {
      onSuccess: (made) => onOpen(made.id),
      onError: (error) => setFailed(errorMessage(error)),
    });
  };
  return (
    <section id="brani" className="scroll-mt-4">
      <Section title="Brani" count={songs?.length}>
        <div className="flex items-center gap-3 px-4 py-2">
          <button
            type="button"
            onClick={start}
            disabled={create.isPending}
            className="cursor-pointer rounded-block border border-accent px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-accent hover:text-surface disabled:cursor-default disabled:border-line disabled:text-ink-faint disabled:hover:bg-transparent"
          >
            Nuovo brano
          </button>
          {failed && <span className="text-[12px] text-danger">Brano non creato: {failed}.</span>}
        </div>
        {query.isPending && <SectionNote>Carico i brani…</SectionNote>}
        {query.isError && !songs && (
          <SectionNote error>Brani non disponibili: {errorMessage(query.error)}.</SectionNote>
        )}
        {songs?.length === 0 && (
          <SectionNote>
            Non ci sono ancora brani: scrivine uno a mano o chiedilo a Claude.
          </SectionNote>
        )}
        {songs && songs.length > 0 && (
          <ul aria-label="Brani" className="divide-y divide-line/60">
            {songs.map((song) => (
              <li key={song.id} className="hover:bg-panel-head/60">
                <button
                  type="button"
                  onClick={() => onOpen(song.id)}
                  aria-label={`Apri il brano ${song.title}`}
                  className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent"
                >
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                    {song.title}
                  </span>
                  <span className="shrink-0 text-[11.5px] text-ink-faint">
                    {song.track_count} tracce · {seconds.format(song.duration_s)} s ·{" "}
                    {formatModified(song.updated_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </section>
  );
}
