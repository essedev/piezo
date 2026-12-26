import { say } from "@engine/locale";
import { formatNumber } from "../../../lib/locale";
import { errorMessage } from "../../../lib/api-client";
import { Section, SectionNote } from "../../home/components/section";
import { formatModified } from "../../home/lib/dates";
import { useMomentPages, useSearchStatus } from "../hooks/use-moments";
import type { MomentSummary } from "../lib/api";
import { featureTags } from "../lib/describe";
import { judgmentSummary } from "../lib/judgment";
import { momentName } from "../lib/names";
import { RenderPlayer } from "./render-player";

const one = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });

/** "I miei momenti": the moments the user saved, newest first, a page at a time. */
export function MomentsSection({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useMomentPages();
  const search = useSearchStatus();
  const moments = query.data?.pages.flatMap((page) => page.moments);
  return (
    <section id="moments" className="scroll-mt-4">
      <Section title={say("My moments", "I miei momenti")} count={moments?.length}>
        {query.isPending && (
          <SectionNote>{say("Loading your moments…", "Carico i tuoi momenti…")}</SectionNote>
        )}
        {query.isError && !moments && (
          <SectionNote error>
            {say("My moments not available:", "I miei momenti non disponibili:")}{" "}
            {errorMessage(query.error)}.{" "}
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="cursor-pointer text-ink underline underline-offset-2 hover:text-accent"
            >
              {say("Try again", "Riprova")}
            </button>
          </SectionNote>
        )}
        {moments?.length === 0 && (
          <SectionNote>
            {say(
              "You have no moments yet. In the workspace press Record, play a few notes on the keyboard, then Stop and Save moment: you will find it here, to listen to and judge.",
              "Non hai ancora momenti. Nello spazio di lavoro premi Registra, suona qualche nota sulla tastiera, poi Ferma e Salva momento: lo ritrovi qui, da ascoltare e giudicare.",
            )}
          </SectionNote>
        )}
        {moments && moments.length > 0 && (
          <ul aria-label={say("My moments", "I miei momenti")} className="divide-y divide-line/60">
            {moments.map((moment) => (
              <Row key={moment.id} moment={moment} onOpen={() => onOpen(moment.id)} />
            ))}
          </ul>
        )}
        {query.hasNextPage && (
          <div className="border-t border-line/60 px-4 py-2">
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
              className="cursor-pointer font-mono text-[10.5px] tracking-[0.06em] text-ink-muted uppercase hover:text-ink disabled:cursor-wait"
            >
              {query.isFetchingNextPage
                ? say("Loading…", "Carico…")
                : say("More moments", "Altri momenti")}
            </button>
          </div>
        )}
        {search.data?.by_description === false && (
          <div className="border-t border-line/60">
            <SectionNote>
              {say(
                "Search by description is off: this server lacks the CLAP model, so a connected agent cannot search the moments by words or by likeness. Everything else works. To add it: docs/SELF_HOSTING.md.",
                "Ricerca per descrizione spenta: su questo server manca il modello CLAP, quindi un agente collegato non può cercare i momenti a parole né per somiglianza. Il resto funziona. Per aggiungerlo: docs/SELF_HOSTING.md.",
              )}
            </SectionNote>
          </div>
        )}
      </Section>
    </section>
  );
}

function Row({ moment, onOpen }: { moment: MomentSummary; onOpen: () => void }) {
  const name = momentName(moment);
  const { annotation, render } = moment;
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 hover:bg-panel-head/60">
      {render ? (
        <RenderPlayer render={render} label={name} compact />
      ) : (
        <span className="size-8 shrink-0" />
      )}
      <button
        type="button"
        onClick={onOpen}
        aria-label={say(`Open the moment ${name}`, `Apri il momento ${name}`)}
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 text-left focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="max-w-full truncate text-[13.5px] text-ink">{name}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-ink-faint">
          <span>{formatModified(moment.created_at)}</span>
          <span>{one(moment.duration_s)} s</span>
          {render && featureTags(render.features).map((tag) => <span key={tag}>{tag}</span>)}
        </span>
      </button>
      <span className="hidden max-w-[40%] shrink-0 truncate text-right text-[11.5px] text-ink-muted sm:block">
        {annotation ? judgmentSummary(annotation) : say("to judge", "da giudicare")}
      </span>
    </li>
  );
}
