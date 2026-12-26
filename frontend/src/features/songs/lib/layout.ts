// How the song screen lays a song out: the width of a beat, how much of the song the timeline
// shows, and the names of notes on the piano roll.
import { barBeats, songDuration, type Song } from "@engine/song";
import { noteName } from "../../../lib/notes";

/** How wide a beat is on the timeline, in px. */
export const BEAT_PX = 18;

/** A MIDI note as the piano roll names it, with a true sharp sign: C♯4, or Do♯4 in Italian. */
export function rollNoteName(note: number): string {
  return noteName(note).replace("#", "♯");
}

/** How many beats the timeline shows: the song, at least four bars, and a bar more to write. */
export function shownBeats(song: Song): number {
  const bar = barBeats(song);
  const clips = song.tracks.flatMap((t) => t.clips.map((c) => c.start_beat + c.length_beats));
  const length = (songDuration(song) * song.tempo_bpm) / 60;
  const last = Math.max(length, ...clips, 4 * bar);
  return (Math.ceil(last / bar) + 1) * bar;
}
