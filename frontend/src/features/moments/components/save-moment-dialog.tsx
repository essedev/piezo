import { useState } from "react";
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

const one = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

/**
 * After a recording, or for a capture: a title, how long the moment lasts, and "Salva momento".
 * The moment is the live patch as it is now; if it changed since the recording ended, the
 * server refuses and the user chooses whether to save it anyway.
 */
export function SaveMomentDialog({ pending, onClose, onSaved }: Props) {
  const { recording, capture } = pending;
  const { save } = useMomentMutations();
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(
    one.format(Math.ceil((recording.proposed_s || 8) * 10) / 10),
  );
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
    <Dialog title={capture ? "Cattura un momento" : "Salva momento"} onClose={onClose}>
      <p className="text-[13px] leading-relaxed text-ink-muted">
        {capture
          ? "Nessuna nota: il momento è quello che la patch fa da sola, dall'inizio."
          : empty
            ? "Non hai suonato nessuna nota: senza note il momento è quello che la patch fa da sola."
            : `${recording.notes.length} note in ${one.format(recording.elapsed_s)} s.`}
        {recording.dropped > 0 && ` ${recording.dropped} note oltre il limite non ci sono.`}
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) submit(false);
        }}
      >
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          Titolo
          <input
            autoFocus
            value={title}
            maxLength={120}
            placeholder="facoltativo"
            onChange={(event) => setTitle(event.target.value)}
            className="rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          Durata in secondi
          <input
            inputMode="decimal"
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            aria-invalid={!valid}
            className="w-28 rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink tabular-nums outline-none focus:border-accent aria-invalid:border-danger"
          />
          <span className="text-[11.5px] text-ink-faint">
            Da {one.format(Math.max(0.5, minimum))} a {MAX_DURATION_S} s; dopo l'ultima nota resta
            il rilascio.
          </span>
        </label>
        {moved && (
          <p role="alert" className="text-[12.5px] leading-relaxed text-warn">
            La patch è cambiata dopo la registrazione: il momento avrebbe la patch di adesso.
          </p>
        )}
        {error && (
          <p role="alert" className="text-[12.5px] text-danger">
            Momento non salvato: {error}.
          </p>
        )}
        <DialogButtons>
          <DialogButton onClick={onClose}>Scarta</DialogButton>
          {moved ? (
            <DialogButton tone="main" disabled={save.isPending} onClick={() => submit(true)}>
              Salva comunque
            </DialogButton>
          ) : (
            <DialogButton tone="main" type="submit" disabled={!valid || save.isPending}>
              {save.isPending ? "Salvo e renderizzo…" : "Salva momento"}
            </DialogButton>
          )}
        </DialogButtons>
      </form>
    </Dialog>
  );
}
