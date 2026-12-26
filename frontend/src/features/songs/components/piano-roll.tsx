// A clip's notes on a grid of sixteenths (docs/features/songs.md #The page (P5)): a click on a step
// puts a note there or takes it away; the clip's length in bars and its loop beside.
import { useState } from "react";
import { say } from "@engine/locale";
import { barBeats, type Clip, type Song } from "@engine/song";
import { GRID_BEATS, clipSpan } from "../lib/edit";
import { rollNoteName } from "../lib/layout";

const ROWS = 24;
const CELL_PX = 22;

interface Props {
  song: Song;
  trackName: string;
  clip: Clip;
  onToggle: (beat: number, note: number) => void;
  onBars: (bars: number) => void;
  onLoop: (beats: number | null) => void;
  onRemove: () => void;
}

/** The piano roll of a clip. */
export function PianoRoll({ song, trackName, clip, onToggle, onBars, onLoop, onRemove }: Props) {
  const lowest = clip.notes.length > 0 ? Math.min(...clip.notes.map((n) => n.note)) : 48;
  const [low, setLow] = useState(() => Math.max(0, Math.min(127 - ROWS, lowest - (lowest % 12))));
  const bar = barBeats(song);
  const span = clipSpan(clip);
  const steps = Math.round(span / GRID_BEATS);
  const bars = clip.length_beats / bar;
  const notes = Array.from({ length: ROWS }, (_, i) => low + ROWS - 1 - i);
  const covers = (note: number, beat: number) =>
    clip.notes.some((n) => n.note === note && n.beat <= beat && beat < n.beat + n.length_beats);
  const starts = (note: number, beat: number) =>
    clip.notes.some((n) => n.note === note && n.beat === beat);
  return (
    <section aria-label="Piano roll" className="rounded-block border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-3 py-2">
        <h2 className="text-[13px] text-ink">
          {trackName}
          {say(", bar", ", battuta")} {clip.start_beat / bar + 1}
        </h2>
        <label className="flex items-center gap-1.5 text-[12px] text-ink-muted">
          {say("Bars", "Battute")}
          <input
            type="number"
            min={1}
            max={64}
            value={bars}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (value >= 1) onBars(value);
            }}
            className="w-14 rounded-block border border-line-strong bg-surface px-1.5 py-0.5 text-[12.5px] text-ink"
          />
        </label>
        <label className="flex items-center gap-1.5 text-[12px] text-ink-muted">
          {say("Loop", "Giro")}
          <select
            value={clip.loop_beats ?? ""}
            onChange={(event) =>
              onLoop(event.target.value === "" ? null : Number(event.target.value))
            }
            className="rounded-block border border-line-strong bg-surface px-1.5 py-0.5 text-[12.5px] text-ink"
          >
            <option value="">{say("the whole clip", "tutta la clip")}</option>
            {[1, 2, 4, 8, 16]
              .filter((b) => b <= clip.length_beats)
              .map((b) => (
                <option key={b} value={b}>
                  {b === 1 ? say("1 beat", "1 battito") : say(`${b} beats`, `${b} battiti`)}
                </option>
              ))}
          </select>
        </label>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLow((l) => Math.max(0, l - 12))}
            className="cursor-pointer rounded-block border border-line px-1.5 py-0.5 text-[11.5px] text-ink-muted hover:text-ink"
          >
            {say("Octave down", "Ottava giù")}
          </button>
          <button
            type="button"
            onClick={() => setLow((l) => Math.min(127 - ROWS, l + 12))}
            className="cursor-pointer rounded-block border border-line px-1.5 py-0.5 text-[11.5px] text-ink-muted hover:text-ink"
          >
            {say("Octave up", "Ottava su")}
          </button>
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="ml-auto cursor-pointer rounded-block px-1.5 py-0.5 text-[11.5px] text-ink-muted hover:text-danger"
        >
          {say("Delete the clip", "Elimina la clip")}
        </button>
      </div>
      <div className="overflow-x-auto p-2">
        <table className="border-collapse">
          <tbody>
            {notes.map((note) => (
              <tr key={note}>
                <th
                  scope="row"
                  className={`pr-2 text-right font-mono text-[10px] font-normal ${
                    note % 12 === 0 ? "text-ink-muted" : "text-ink-faint"
                  }`}
                >
                  {rollNoteName(note)}
                </th>
                {Array.from({ length: steps }, (_, step) => {
                  const beat = step * GRID_BEATS;
                  const on = covers(note, beat);
                  const head = starts(note, beat);
                  return (
                    <td key={step} className="p-0">
                      <button
                        type="button"
                        aria-label={say(
                          `${rollNoteName(note)} at step ${step + 1}`,
                          `${rollNoteName(note)} al passo ${step + 1}`,
                        )}
                        aria-pressed={head}
                        onClick={() => onToggle(beat, note)}
                        style={{ width: CELL_PX, height: 14 }}
                        className={`block cursor-pointer border-r border-b ${
                          step % 4 === 0 ? "border-l-line-strong" : ""
                        } ${
                          on
                            ? "border-accent/40 bg-accent"
                            : `border-line/50 hover:bg-panel-head ${
                                [1, 3, 6, 8, 10].includes(note % 12) ? "bg-surface" : ""
                              }`
                        }`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
