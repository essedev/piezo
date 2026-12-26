import { useState } from "react";
import { say } from "@engine/locale";
import { formatNumber } from "../../../lib/locale";
import { ApiError, errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import type { PendingMoment } from "../hooks/use-recorder";
import { useMomentMutations } from "../hooks/use-moments";
import { MAX_DURATION_S } from "../lib/recorder";
import { momentName } from "../lib/names";

interface Props {
  pending: PendingMoment;
  onClose: () => void;
  // The moment is saved (and rendered), with the name the page reports.
  onSaved: (name: string) => void;
}

const one = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });

/**
 * After a recording, or for a capture: a title, how long the moment lasts, and "Save moment".
 * The moment is the live patch as it is now; if it changed since the recording ended, the
 * server refuses and the user chooses whether to save it anyway.
 */
export function SaveMomentDialog({ pending, onClose, onSaved }: Props) {
  const { recording, capture } = pending;
  const { save } = useMomentMutations();
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(one(Math.ceil((recording.proposed_s || 8) * 10) / 10));
  const [moved, setMoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Every note must start before the end: the shortest moment still holds the last one.
  const lastStart = Math.max(0, ...recording.notes.map((n) => n.time_s));
  const minimum = Math.min(MAX_DURATION_S, Math.ceil((lastStart + 0.1) * 10) / 10);
  const seconds = Number(duration.replace(",", "."));
  const valid =
    Number.isFinite(seconds) && seconds >= Math.max(0.5, minimum) && seconds <= MAX_DURATION_S;
  const empty = !capture && recording.notes.length === 0;

  const submit = (force: boolean) => {
    setError(null);
    save.mutate(
      {
        title: title.trim() || null,
        notes: recording.notes,
        duration_s: seconds,
        ...(force ? {} : { live_version: pending.version }),
      },
      {
        onSuccess: (moment) => onSaved(momentName(moment)),
        onError: (failure) => {
          if (!force && failure instanceof ApiError && failure.status === 409) setMoved(true);
          else setError(errorMessage(failure));
        },
      },
    );
  };

  return (
    <Dialog
      title={
        capture
          ? say("Capture a moment", "Cattura un momento")
          : say("Save moment", "Salva momento")
      }
      onClose={onClose}
    >
      <p className="text-[13px] leading-relaxed text-ink-muted">
        {capture
          ? say(
              "No notes: the moment is what the patch does on its own, from the start.",
              "Nessuna nota: il momento è quello che la patch fa da sola, dall'inizio.",
            )
          : empty
            ? say(
                "You played no notes: without notes the moment is what the patch does on its own.",
                "Non hai suonato nessuna nota: senza note il momento è quello che la patch fa da sola.",
              )
            : say(
                `${recording.notes.length} notes in ${one(recording.elapsed_s)} s.`,
                `${recording.notes.length} note in ${one(recording.elapsed_s)} s.`,
              )}
        {recording.dropped > 0 &&
          say(
            ` ${recording.dropped} notes past the limit are left out.`,
            ` ${recording.dropped} note oltre il limite non ci sono.`,
          )}
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) submit(false);
        }}
      >
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          {say("Title", "Titolo")}
          <input
            autoFocus
            value={title}
            maxLength={120}
            placeholder={say("optional", "facoltativo")}
            onChange={(event) => setTitle(event.target.value)}
            className="rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          {say("Length in seconds", "Durata in secondi")}
          <input
            inputMode="decimal"
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            aria-invalid={!valid}
            className="w-28 rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink tabular-nums outline-none focus:border-accent aria-invalid:border-danger"
          />
          <span className="text-[11.5px] text-ink-faint">
            {say("From", "Da")} {one(Math.max(0.5, minimum))} {say("to", "a")} {MAX_DURATION_S}{" "}
            {say(
              "s; the release stays after the last note.",
              "s; dopo l'ultima nota resta il rilascio.",
            )}
          </span>
        </label>
        {moved && (
          <p role="alert" className="text-[12.5px] leading-relaxed text-warn">
            {say(
              "The patch changed after the recording: the moment would have the patch as it is now.",
              "La patch è cambiata dopo la registrazione: il momento avrebbe la patch di adesso.",
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-[12.5px] text-danger">
            {say("Moment not saved:", "Momento non salvato:")} {error}.
          </p>
        )}
        <DialogButtons>
          <DialogButton onClick={onClose}>{say("Discard", "Scarta")}</DialogButton>
          {moved ? (
            <DialogButton tone="main" disabled={save.isPending} onClick={() => submit(true)}>
              {say("Save anyway", "Salva comunque")}
            </DialogButton>
          ) : (
            <DialogButton tone="main" type="submit" disabled={!valid || save.isPending}>
              {save.isPending
                ? say("Saving and rendering…", "Salvo e renderizzo…")
                : say("Save moment", "Salva momento")}
            </DialogButton>
          )}
        </DialogButtons>
      </form>
    </Dialog>
  );
}
