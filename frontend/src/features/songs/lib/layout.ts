// How the song screen lays a song out: the width of a beat, how much of the song the timeline
// shows, and the names of notes on the piano roll.
import { barBeats, songDuration, type Song } from "@engine/song";

/** How wide a beat is on the timeline, in px. */
export const BEAT_PX = 18;

const NAMES = ["Do", "Do♯", "Re", "Re♯", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "La♯", "Si"];

/** A MIDI note as the page names it: 60 is Do4, as on the Carillon. */
export function noteName(note: number): string {
  return `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

/** How many beats the timeline shows: the song, at least four bars, and a bar more to write. */
export function shownBeats(song: Song): number {
  const bar = barBeats(song);
  const clips = song.tracks.flatMap((t) => t.clips.map((c) => c.start_beat + c.length_beats));
  const length = song.length_beats ?? (songDuration(song) * song.tempo_bpm) / 60;
  const last = Math.max(length, ...clips, 4 * bar);
  return (Math.ceil(last / bar) + 1) * bar;
}
