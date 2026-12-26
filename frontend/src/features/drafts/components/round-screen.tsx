import { useState } from "react";
import { read, say, type Text } from "@engine/locale";
import { formatNumber } from "../../../lib/locale";
import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import { Section, SectionNote } from "../../home/components/section";
import { Logo, Message, ToolButton } from "../../workspace/components/chrome";
import { JudgmentForm } from "../../moments/components/judgment-form";
import { RenderPlayer } from "../../moments/components/render-player";
import { featureTags } from "../../moments/lib/describe";
import { judgmentSummary } from "../../moments/lib/judgment";
import { SongRender } from "../../songs/components/song-render";
import { useNoveltyThreshold } from "../../preferences/hooks/use-features";
import { useChooseDraft, useDeleteRound, useRound } from "../hooks/use-drafts";
import { playable, type Draft, type DraftStatus, type RoundDetail } from "../lib/api";

interface Props {
  id: string;
  audio: React.ReactNode;
  message: string | null;
  onHome: () => void;
}

const one = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });
const two = (value: number) =>
  formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Drafts arrive while an agent works on the round: the page looks again now and then.
const REFRESH_MS = 10_000;

const STATUS: Record<DraftStatus, { label: Text; className: string }> = {
  proposed: {
    label: { en: "proposed", it: "proposta" },
    className: "bg-panel-head text-ink-muted",
  },
  discarded: { label: { en: "discarded", it: "scartata" }, className: "bg-danger/15 text-danger" },
  chosen: { label: { en: "chosen", it: "scelta" }, className: "bg-accent/15 text-accent" },
};

/** A round of drafts: the intent, each draft with what it commits to, and the user's choice. */
export function RoundScreen({ id, audio, message, onHome }: Props) {
  const query = useRound(id, REFRESH_MS);
  const round = query.data;
  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <header className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-1.5">
        <button
          type="button"
          onClick={onHome}
          aria-label={say("Main menu", "Menu principale")}
          className="flex cursor-pointer rounded-block focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Logo />
        </button>
        <span className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
          {say("Drafts", "Bozze")}
        </span>
        <div className="ml-auto flex items-center gap-4">
          {audio}
          <ToolButton onClick={onHome}>{say("All drafts", "Tutte le bozze")}</ToolButton>
        </div>
      </header>
      {message && (
        <div className="border-b border-line bg-surface px-4 py-1.5">
          <Message text={message} />
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-5 sm:px-6">
        {query.isPending && (
          <SectionNote>{say("Loading the drafts…", "Carico le bozze…")}</SectionNote>
        )}
        {query.isError && !round && (
          <SectionNote error>
            {say("Drafts not available:", "Bozze non disponibili:")} {errorMessage(query.error)}.{" "}
            <button type="button" onClick={onHome} className="cursor-pointer underline">
              {say("Back to the menu", "Torna al menu")}
            </button>
          </SectionNote>
        )}
        {round && <Round round={round} onHome={onHome} />}
      </main>
    </div>
  );
}

function Round({ round, onHome }: { round: RoundDetail; onHome: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const choose = useChooseDraft(round.id);
  const remove = useDeleteRound();
  const draft = round.drafts.find((d) => d.id === picked) ?? null;
  const render = draft?.render?.song_version === draft?.version ? draft?.render : null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-[20px] text-ink">{round.title}</h1>
          <DialogButton onClick={() => setDeleting(true)}>
            {say("Delete the round", "Elimina il giro")}
          </DialogButton>
        </div>
        <p className="text-[13.5px] leading-relaxed text-ink-muted">{round.intent}</p>
        <NoveltyThreshold fallback={round.novelty_threshold} />
        {round.avoid.length > 0 && (
          <ul aria-label={say("To avoid", "Da evitare")} className="flex flex-wrap gap-1.5">
            {round.avoid.map((line) => (
              <li
                key={line}
                className="rounded-block border border-line px-2 py-0.5 text-[12px] text-ink-muted"
              >
                {line}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Section title={say("The drafts", "Le bozze")} count={round.drafts.length}>
        {round.drafts.length === 0 ? (
          <SectionNote>
            {say(
              "The agent has not written any drafts for this round yet: they arrive here as soon as it makes them.",
              "L'agente non ha ancora scritto bozze per questo giro: arrivano qui appena le crea.",
            )}
          </SectionNote>
        ) : (
          <ul
            aria-label={say("Drafts of the round", "Bozze del giro")}
            className="grid grid-cols-1 gap-px bg-line/60 md:grid-cols-2 xl:grid-cols-3"
          >
            {round.drafts.map((d) => (
              <DraftCard
                key={d.id}
                draft={d}
                picked={d.id === picked}
                onPick={() => setPicked(d.id)}
              />
            ))}
          </ul>
        )}
      </Section>
      {draft && render && (
        <Section
          title={say(`Your judgment of ${draft.title}`, `Il tuo giudizio su ${draft.title}`)}
        >
          <div className="p-4">
            <JudgmentForm
              key={render.id}
              past={draft.judgment ? [draft.judgment] : []}
              saveLabel={say(
                "Save the judgment and use this draft",
                "Salva il giudizio e usa questa bozza",
              )}
              onSave={(judgment) =>
                choose.mutateAsync({
                  songId: draft.id,
                  renderId: render.id,
                  judgment,
                })
              }
            />
          </div>
        </Section>
      )}
      {deleting && (
        <Dialog
          title={say("Delete the round", "Elimina il giro")}
          onClose={() => setDeleting(false)}
        >
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {say("Delete", "Eliminare")} <span className="text-ink">{round.title}</span>{" "}
            {say(
              "and its drafts? The draft you chose stays among your songs. This cannot be undone.",
              "con le sue bozze? La bozza scelta resta fra i tuoi brani. Non si può annullare.",
            )}
          </p>
          {remove.isError && (
            <p role="alert" className="text-[12px] text-danger">
              {say("Round not deleted:", "Giro non eliminato:")} {errorMessage(remove.error)}.
            </p>
          )}
          <DialogButtons>
            <DialogButton autoFocus onClick={() => setDeleting(false)}>
              {say("Cancel", "Annulla")}
            </DialogButton>
            <DialogButton
              tone="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate(round.id, { onSuccess: onHome })}
            >
              {say("Delete", "Elimina")}
            </DialogButton>
          </DialogButtons>
        </Dialog>
      )}
    </div>
  );
}

// The user tunes it listening to the drafts it discards: it applies to the next measures.
function NoveltyThreshold({ fallback }: { fallback: number }) {
  const threshold = useNoveltyThreshold(fallback);
  const [text, setText] = useState(two(threshold.value));
  const save = () => {
    const value = Number(text.replace(",", "."));
    if (Number.isFinite(value) && value >= 0 && value <= 1) threshold.set(value);
    else setText(two(threshold.value));
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
      <label htmlFor="novelty-threshold">{say("Novelty threshold", "Soglia di novità")}</label>
      <input
        id="novelty-threshold"
        inputMode="decimal"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => event.key === "Enter" && save()}
        className="w-16 rounded-block border border-line-strong bg-surface px-2 py-1 text-[12.5px] text-ink outline-none focus:border-accent"
      />
      <span>
        {say(
          "below this novelty a draft is discarded on its own. It applies to the measures of the next renders.",
          "sotto questa novità una bozza si scarta da sola. Vale per le misure dei prossimi render.",
        )}
      </span>
      {threshold.error && (
        <span role="alert" className="text-danger">
          {say("Threshold not saved:", "Soglia non salvata:")} {errorMessage(threshold.error)}.
        </span>
      )}
    </div>
  );
}

function DraftCard({
  draft,
  picked,
  onPick,
}: {
  draft: Draft;
  picked: boolean;
  onPick: () => void;
}) {
  const status = STATUS[draft.status];
  const render = draft.render?.song_version === draft.version ? draft.render : null;
  return (
    <li
      aria-label={say(`Draft ${draft.title}`, `Bozza ${draft.title}`)}
      className={`flex flex-col gap-3 p-4 ${picked ? "bg-panel-head" : "bg-panel"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 truncate text-[14.5px] text-ink">{draft.title}</h3>
        <span className={`shrink-0 rounded-block px-1.5 py-0.5 text-[11px] ${status.className}`}>
          {read(status.label)}
        </span>
      </div>
      <ul
        aria-label={say("Commitments", "Impegni")}
        className="flex flex-col gap-1 text-[12.5px] text-ink-muted"
      >
        {draft.commitments.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {draft.discard_reason && (
        <p className="text-[12px] text-danger">
          {say("Discarded:", "Scartata:")} {draft.discard_reason}
        </p>
      )}
      {draft.accents_within !== null && (
        <p className={`text-[12px] ${draft.accents_within ? "text-ink-muted" : "text-danger"}`}>
          {draft.worst_accent_ms === null
            ? say("No sound on the video's accents.", "Nessun suono sugli accenti del video.")
            : draft.accents_within
              ? say(
                  `Hits the video's accents, the farthest by ${one(draft.worst_accent_ms)} ms.`,
                  `Accenti del video presi, il più lontano a ${one(draft.worst_accent_ms)} ms.`,
                )
              : say(
                  `One of the video's accents misses the sound by ${one(draft.worst_accent_ms)} ms.`,
                  `Un accento del video manca il suono di ${one(draft.worst_accent_ms)} ms.`,
                )}
        </p>
      )}
      {draft.novelty !== null && (
        <p className="text-[12px] text-ink-muted">
          {say("Novelty", "Novità")} {two(draft.novelty)}
          {draft.nearest_title &&
            say(
              ` compared to “${draft.nearest_title}”, the closest song`,
              ` rispetto a «${draft.nearest_title}», il brano più vicino`,
            )}
        </p>
      )}
      <p className="flex flex-wrap gap-x-3 text-[11.5px] text-ink-faint">
        <span>{one(draft.tempo_bpm)} BPM</span>
        <span>{draft.meter}</span>
        <span>{one(draft.duration_s)} s</span>
        <span>
          {draft.track_count === 1
            ? say("1 track", "1 traccia")
            : say(`${draft.track_count} tracks`, `${draft.track_count} tracce`)}
        </span>
        {render && featureTags(render.features).map((tag) => <span key={tag}>{tag}</span>)}
      </p>
      {render ? (
        <RenderPlayer render={playable(render)} label={draft.title} />
      ) : (
        <p className="text-[12px] text-ink-muted">
          {draft.render
            ? say("The render is of an earlier version.", "Il render è di una versione precedente.")
            : say("There is no render to listen to yet.", "Non c'è ancora un render da ascoltare.")}
        </p>
      )}
      <SongRender id={draft.id} version={draft.version} playerRenderId={render?.id} />
      {draft.judgment && (
        <p className="text-[12px] text-ink-muted">{judgmentSummary(draft.judgment)}</p>
      )}
      {render && (
        <div className="mt-auto flex justify-end">
          <DialogButton tone={picked ? "main" : undefined} onClick={onPick} disabled={picked}>
            {picked
              ? say("Judge it below", "Giudicala qui sotto")
              : say("Choose this draft", "Scegli questa bozza")}
          </DialogButton>
        </div>
      )}
    </li>
  );
}
