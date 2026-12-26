import { useState } from "react";
import { say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import { DialogButton } from "../../documents/components/dialog";
import type { Judgment } from "../lib/api";
import { describePoint, type Point } from "../lib/judgment";
import { JudgmentPlane } from "./judgment-plane";
import { WordChips } from "./word-chips";

interface Props {
  // Past judgments of the same sound: their points stay faint on the plane.
  past: Pick<Judgment, "valence" | "arousal">[];
  // Saves the judgment of the render the user listens to.
  onSave: (judgment: Judgment) => Promise<unknown>;
  // The label of the button, "Save judgment" when left out.
  saveLabel?: string;
}

/** The user's judgment after listening: a point on the plane, words, a note. */
export function JudgmentForm({
  past,
  onSave,
  saveLabel = say("Save judgment", "Salva giudizio"),
}: Props) {
  const [point, setPoint] = useState<Point | null>(null);
  const [words, setWords] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const empty = point === null && words.length === 0 && note.trim() === "";
  const pastPoints = past.flatMap((a) =>
    a.valence !== null && a.arousal !== null ? [{ valence: a.valence, arousal: a.arousal }] : [],
  );

  const submit = async () => {
    setPending(true);
    setFailed(null);
    try {
      await onSave({
        valence: point?.valence ?? null,
        arousal: point?.arousal ?? null,
        words,
        note: note.trim() || null,
      });
      setPoint(null);
      setWords([]);
      setNote("");
      setSaved(true);
    } catch (error) {
      setFailed(errorMessage(error));
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      aria-label={say("Your judgment", "Il tuo giudizio")}
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty) void submit();
      }}
    >
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        {say(
          "Listen, then say what it makes you feel: a point on the plane, a few words, a note. It helps to learn what you hear in a sound.",
          "Ascolta, poi di' cosa ti trasmette: un punto sul piano, qualche parola, una nota. Serve a capire cosa senti tu in un suono.",
        )}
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
            {point ? describePoint(point) : say("no point", "nessun punto")}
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
            {say("Note", "Nota")}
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
                {say("Judgment saved.", "Giudizio salvato.")}
              </span>
            )}
            {failed && (
              <span role="alert" className="text-[12px] text-danger">
                {say("Judgment not saved:", "Giudizio non salvato:")} {failed}.
              </span>
            )}
            <DialogButton tone="main" type="submit" disabled={empty || pending}>
              {saveLabel}
            </DialogButton>
          </div>
        </div>
      </div>
    </form>
  );
}
