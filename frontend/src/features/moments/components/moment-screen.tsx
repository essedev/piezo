import { useState } from "react";
import { say } from "@engine/locale";
import { formatNumber } from "../../../lib/locale";
import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import { Section, SectionNote } from "../../home/components/section";
import { formatModified } from "../../home/lib/dates";
import { Logo, Message, ToolButton } from "../../workspace/components/chrome";
import { useMoment, useMomentMutations } from "../hooks/use-moments";
import type { MomentDetail } from "../lib/api";
import { AnnotationHistory } from "./annotation-history";
import { JudgmentForm } from "./judgment-form";
import { momentName } from "../lib/names";
import { RenderPanel } from "./render-panel";

interface Props {
  id: string;
  audio: React.ReactNode;
  message: string | null;
  onHome: () => void;
  // Opens the moment's patch on the live patch, asking first over unsaved changes.
  onOpenPatch: (moment: MomentDetail) => void;
}

const one = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });

/** A moment: listen to its render, read its measures, judge it, open its patch. */
export function MomentScreen({ id, audio, message, onHome, onOpenPatch }: Props) {
  const query = useMoment(id);
  const moment = query.data;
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
          {say("Moment", "Momento")}
        </span>
        <div className="ml-auto flex items-center gap-4">
          {audio}
          <ToolButton onClick={onHome}>{say("My moments", "I miei momenti")}</ToolButton>
        </div>
      </header>
      {message && (
        <div className="border-b border-line bg-surface px-4 py-1.5">
          <Message text={message} />
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-5 sm:px-6">
        {query.isPending && (
          <SectionNote>{say("Loading the moment…", "Carico il momento…")}</SectionNote>
        )}
        {query.isError && (
          <SectionNote error>
            {say("Moment not available:", "Momento non disponibile:")} {errorMessage(query.error)}.{" "}
            <button type="button" onClick={onHome} className="cursor-pointer underline">
              {say("Back to the menu", "Torna al menu")}
            </button>
          </SectionNote>
        )}
        {moment && <Detail moment={moment} onHome={onHome} onOpenPatch={onOpenPatch} />}
      </main>
    </div>
  );
}

function Detail({
  moment,
  onHome,
  onOpenPatch,
}: {
  moment: MomentDetail;
  onHome: () => void;
  onOpenPatch: (moment: MomentDetail) => void;
}) {
  const { remove, annotate } = useMomentMutations();
  const [deleting, setDeleting] = useState(false);
  const name = momentName(moment);
  const { render } = moment;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Title moment={moment} />
          <p className="flex flex-wrap gap-x-4 text-[12px] text-ink-faint">
            <span>
              {say("Saved", "Salvato")} {formatModified(moment.created_at)}
            </span>
            <span>{one(moment.duration_s)} s</span>
            <span>
              {moment.note_count === 0
                ? say("no notes", "senza note")
                : say(`${moment.note_count} notes`, `${moment.note_count} note`)}
            </span>
          </p>
        </div>
        <div className="flex gap-2">
          <DialogButton onClick={() => setDeleting(true)}>{say("Delete", "Elimina")}</DialogButton>
          <DialogButton tone="main" onClick={() => onOpenPatch(moment)}>
            {say("Open this moment's patch", "Apri la patch di questo momento")}
          </DialogButton>
        </div>
      </div>
      <Section title={say("Listening", "Ascolto")}>
        <div className="p-4">
          <RenderPanel moment={moment} name={name} />
        </div>
      </Section>
      {render && (
        <Section title={say("Your judgment", "Il tuo giudizio")}>
          <div className="p-4">
            <JudgmentForm
              key={render.id}
              past={moment.annotations}
              onSave={(judgment) =>
                annotate.mutateAsync({
                  id: moment.id,
                  annotation: { ...judgment, render_id: render.id },
                })
              }
            />
          </div>
        </Section>
      )}
      <Section title={say("Judgments given", "Giudizi dati")} count={moment.annotations.length}>
        <div className="px-4 py-2">
          <AnnotationHistory
            momentId={moment.id}
            annotations={moment.annotations}
            shownRender={moment.render?.id ?? null}
          />
        </div>
      </Section>
      {deleting && (
        <Dialog title={say("Delete moment", "Elimina momento")} onClose={() => setDeleting(false)}>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {say("Delete", "Eliminare")} <span className="text-ink">{name}</span>{" "}
            {say(
              "with its audio and your judgments? This cannot be undone.",
              "con il suo audio e i tuoi giudizi? Non si può annullare.",
            )}
          </p>
          {remove.isError && (
            <p role="alert" className="text-[12px] text-danger">
              {say("Moment not deleted:", "Momento non eliminato:")} {errorMessage(remove.error)}.
            </p>
          )}
          <DialogButtons>
            <DialogButton autoFocus onClick={() => setDeleting(false)}>
              {say("Cancel", "Annulla")}
            </DialogButton>
            <DialogButton
              tone="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate(moment.id, { onSuccess: onHome })}
            >
              {say("Delete", "Elimina")}
            </DialogButton>
          </DialogButtons>
        </Dialog>
      )}
    </div>
  );
}

/** The title, edited in place: Enter or leaving the field saves it, empty removes it. */
function Title({ moment }: { moment: MomentDetail }) {
  const { retitle } = useMomentMutations();
  const [draft, setDraft] = useState(moment.title ?? "");
  const commit = () => {
    const next = draft.trim() || null;
    if (next !== moment.title) retitle.mutate({ id: moment.id, title: next });
  };
  return (
    <>
      <input
        aria-label={say("Moment title", "Titolo del momento")}
        value={draft}
        maxLength={120}
        placeholder={momentName({ ...moment, title: null })}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className="w-full rounded-block border border-transparent bg-transparent px-1 py-0.5 text-[20px] text-ink outline-none placeholder:text-ink-muted hover:border-line focus:border-accent"
      />
      {retitle.isError && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Title not saved:", "Titolo non salvato:")} {errorMessage(retitle.error)}.
        </p>
      )}
    </>
  );
}
