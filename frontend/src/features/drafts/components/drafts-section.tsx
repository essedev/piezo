import { say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import { Section, SectionNote } from "../../home/components/section";
import { formatModified } from "../../home/lib/dates";
import { useRounds } from "../hooks/use-drafts";
import type { RoundSummary } from "../lib/api";

/** "Bozze": the rounds of drafts an agent proposed, newest first, each to listen and choose. */
export function DraftsSection({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useRounds();
  const rounds = query.data;
  return (
    <section id="drafts" className="scroll-mt-4">
      <Section title={say("Drafts", "Bozze")} count={rounds?.length}>
        {query.isPending && (
          <SectionNote>{say("Loading the drafts…", "Carico le bozze…")}</SectionNote>
        )}
        {query.isError && !rounds && (
          <SectionNote error>
            {say("Drafts not available:", "Bozze non disponibili:")} {errorMessage(query.error)}.{" "}
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="cursor-pointer text-ink underline underline-offset-2 hover:text-accent"
            >
              {say("Try again", "Riprova")}
            </button>
          </SectionNote>
        )}
        {rounds?.length === 0 && (
          <SectionNote>
            {say(
              "No drafts yet. Ask Claude for a new song: it proposes several versions, and they arrive here for you to listen to, choose and judge.",
              "Non ci sono ancora bozze. Chiedi a Claude un brano nuovo: propone più versioni diverse, che arrivano qui da ascoltare, scegliere e giudicare.",
            )}
          </SectionNote>
        )}
        {rounds && rounds.length > 0 && (
          <ul
            aria-label={say("Rounds of drafts", "Giri di bozze")}
            className="divide-y divide-line/60"
          >
            {rounds.map((round) => (
              <Row key={round.id} round={round} onOpen={() => onOpen(round.id)} />
            ))}
          </ul>
        )}
      </Section>
    </section>
  );
}

function Row({ round, onOpen }: { round: RoundSummary; onOpen: () => void }) {
  const proposed = round.draft_count - round.discarded_count;
  return (
    <li className="hover:bg-panel-head/60">
      <button
        type="button"
        onClick={onOpen}
        aria-label={say(`Open the drafts ${round.title}`, `Apri le bozze ${round.title}`)}
        className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="max-w-full truncate text-[13.5px] text-ink">{round.title}</span>
          <span className="max-w-full truncate text-[11.5px] text-ink-faint">{round.intent}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 text-[11.5px]">
          <span className={round.chosen_song_id ? "text-ink-muted" : "text-accent"}>
            {round.chosen_song_id
              ? say("chosen", "scelta fatta")
              : say("to choose", "da scegliere")}
          </span>
          <span className="text-ink-faint">
            {proposed === 1
              ? say("1 draft", "1 bozza")
              : say(`${proposed} drafts`, `${proposed} bozze`)}
            {round.discarded_count === 1 && say(", 1 discarded", ", 1 scartata")}
            {round.discarded_count > 1 &&
              say(
                `, ${round.discarded_count} discarded`,
                `, ${round.discarded_count} scartate`,
              )}{" "}
            · {formatModified(round.created_at)}
          </span>
        </span>
      </button>
    </li>
  );
}
