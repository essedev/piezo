import { useState } from "react";
import { errorMessage } from "../../../lib/api-client";
import { DialogButton } from "../../documents/components/dialog";
import { useMomentMutations } from "../hooks/use-moments";
import type { Annotation, Render } from "../lib/api";
import { describePoint, type Point } from "../lib/judgment";
import { JudgmentPlane } from "./judgment-plane";
import { WordChips } from "./word-chips";

interface Props {
  momentId: string;
  // The render the user listens to: the judgment is about it.
  render: Render;
  past: Annotation[];
}

/** The user's judgment after listening: a point on the plane, words, a note. */
export function JudgmentForm({ momentId, render, past }: Props) {
  const { annotate } = useMomentMutations();
  const [point, setPoint] = useState<Point | null>(null);
  const [words, setWords] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const empty = point === null && words.length === 0 && note.trim() === "";
  const pastPoints = past.flatMap((a) =>
    a.valence !== null && a.arousal !== null ? [{ valence: a.valence, arousal: a.arousal }] : [],
  );

  const submit = () =>
    annotate.mutate(
      {
        id: momentId,
        annotation: {
          render_id: render.id,
          valence: point?.valence ?? null,
          arousal: point?.arousal ?? null,
          words,
          note: note.trim() || null,
        },
      },
      {
        onSuccess: () => {
          setPoint(null);
          setWords([]);
          setNote("");
          setSaved(true);
        },
      },
    );

  return (
    <form
      aria-label="Il tuo giudizio"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty) submit();
      }}
    >
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        Ascolta, poi di' cosa ti trasmette: un punto sul piano, qualche parola, una nota. Serve a
        capire cosa senti tu in un suono.
      </p>
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex flex-col gap-1">
          <JudgmentPlane
            value={point}
            onChange={(next) => {
              setPoint(next);
              setSaved(false);
            }}
            past={pastPoints}
          />
          <p className="min-h-4 text-center text-[12px] text-ink-muted">
            {point ? describePoint(point) : "nessun punto"}
          </p>
        </div>
        <div className="flex min-w-56 flex-1 flex-col gap-3">
          <WordChips
            words={words}
            onChange={(next) => {
              setWords(next);
              setSaved(false);
            }}
          />
          <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
            Nota
            <textarea
              value={note}
              maxLength={500}
              rows={3}
              onChange={(event) => {
                setNote(event.target.value);
                setSaved(false);
              }}
              className="resize-y rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
            />
          </label>
          <div className="flex items-center justify-end gap-3">
            {saved && (
              <span role="status" className="text-[12px] text-ink-muted">
                Giudizio salvato.
              </span>
            )}
            {annotate.isError && (
              <span role="alert" className="text-[12px] text-danger">
                Giudizio non salvato: {errorMessage(annotate.error)}.
              </span>
            )}
            <DialogButton tone="main" type="submit" disabled={empty || annotate.isPending}>
              Salva giudizio
            </DialogButton>
          </div>
        </div>
      </div>
    </form>
  );
}
