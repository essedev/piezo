// What the page changes in a song by hand (docs/features/songs.md #The page (P5)), as pure
// functions on the document: the page saves the result whole, and the backend checks it as
// any song.
import type { Patch } from "@engine/patch";
import { barBeats, type Clip, type ClipNote, type Song, type SongTrack } from "@engine/song";

/** The piano roll's grid: a sixteenth note, in beats. */
export const GRID_BEATS = 0.25;

/** An empty song, as the backend starts one. */
export function emptySong(): Song {
  return {
    schema_version: 1,
    tempo_bpm: 120,
    meter: { beats: 4, unit: 4 },
    length_beats: null,
    tracks: [],
  };
}

/** A track id free in the song, from a name: "basso", "basso-2"... */
export function freeTrackId(song: Song, name: string): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/^[^a-z]+/, "") || "traccia";
  const taken = new Set(song.tracks.map((t) => t.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The song with a new track playing a copy of `patch`, linked to the saved patch it came from. */
export function addTrack(
  song: Song,
  name: string,
  patch: Patch,
  sourcePatchId: string | null,
): Song {
  const track: SongTrack = {
    id: freeTrackId(song, name),
    name: name.slice(0, 60),
    patch,
    source_patch_id: sourcePatchId,
    gain_db: 0,
    pan: 0,
    muted: false,
    clips: [],
    automation: [],
  };
  return { ...song, tracks: [...song.tracks, track] };
}

function withTrack(song: Song, trackId: string, change: (t: SongTrack) => SongTrack): Song {
  return { ...song, tracks: song.tracks.map((t) => (t.id === trackId ? change(t) : t)) };
}

/** The song without a track. */
export function removeTrack(song: Song, trackId: string): Song {
  return { ...song, tracks: song.tracks.filter((t) => t.id !== trackId) };
}

/** The song with a track muted or playing. */
export function setMuted(song: Song, trackId: string, muted: boolean): Song {
  return withTrack(song, trackId, (t) => ({ ...t, muted }));
}

/** The song with a track's level in the mix, in dB. */
export function setGain(song: Song, trackId: string, gainDb: number): Song {
  return withTrack(song, trackId, (t) => ({ ...t, gain_db: gainDb }));
}

/** The song at another tempo: beats stay, seconds move. */
export function setTempo(song: Song, tempoBpm: number): Song {
  return { ...song, tempo_bpm: tempoBpm };
}

/** Where a clip that starts in a bar goes: the start of that bar. */
export function barStart(song: Song, beat: number): number {
  const bar = barBeats(song);
  return Math.floor(beat / bar) * bar;
}

/** The song with an empty clip of one bar on a track, from the start of the bar at `beat`;
 * the same song when a clip of the track already covers that bar's start. */
export function addClip(song: Song, trackId: string, beat: number): { song: Song; index: number } {
  const start = barStart(song, beat);
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track) return { song, index: -1 };
  const covering = track.clips.findIndex(
    (c) => c.start_beat <= start && start < c.start_beat + c.length_beats,
  );
  if (covering >= 0) return { song, index: covering };
  const clip: Clip = { start_beat: start, length_beats: barBeats(song), notes: [] };
  return {
    song: withTrack(song, trackId, (t) => ({ ...t, clips: [...t.clips, clip] })),
    index: track.clips.length,
  };
}

function withClip(song: Song, trackId: string, index: number, change: (c: Clip) => Clip): Song {
  return withTrack(song, trackId, (t) => ({
    ...t,
    clips: t.clips.map((c, i) => (i === index ? change(c) : c)),
  }));
}

/** The song without a clip. */
export function removeClip(song: Song, trackId: string, index: number): Song {
  return withTrack(song, trackId, (t) => ({ ...t, clips: t.clips.filter((_, i) => i !== index) }));
}

/** How long a clip's notes may run: its loop, or the clip itself. */
export function clipSpan(clip: Clip): number {
  return clip.loop_beats ?? clip.length_beats;
}

/**
 * The song with a note toggled in a clip, on the piano roll's grid: a note starting on that
 * step at that pitch goes away, otherwise a new one a step long comes in.
 */
export function toggleNote(
  song: Song,
  trackId: string,
  index: number,
  beat: number,
  note: number,
  velocity = 0.8,
): Song {
  return withClip(song, trackId, index, (clip) => {
    if (beat < 0 || beat >= clipSpan(clip)) return clip;
    const found = clip.notes.findIndex((n) => n.beat === beat && n.note === note);
    if (found >= 0) return { ...clip, notes: clip.notes.filter((_, i) => i !== found) };
    const added: ClipNote = { beat, note, velocity, length_beats: GRID_BEATS };
    const notes = [...clip.notes, added].sort((a, b) => a.beat - b.beat || a.note - b.note);
    return { ...clip, notes };
  });
}

/** The song with a clip's length, in bars: notes that would start past it go away. */
export function setClipBars(song: Song, trackId: string, index: number, bars: number): Song {
  const length = Math.max(1, Math.round(bars)) * barBeats(song);
  return withClip(song, trackId, index, (clip) => {
    const loop = clip.loop_beats != null && clip.loop_beats > length ? length : clip.loop_beats;
    const span = loop ?? length;
    return {
      ...clip,
      length_beats: length,
      loop_beats: loop,
      notes: clip.notes.filter((n) => n.beat < span),
    };
  });
}

/** The song with a clip looping its first `beats` (null plays the notes once): notes past the
 * loop go away. */
export function setClipLoop(
  song: Song,
  trackId: string,
  index: number,
  beats: number | null,
): Song {
  return withClip(song, trackId, index, (clip) => {
    const loop = beats == null ? null : Math.min(beats, clip.length_beats);
    return {
      ...clip,
      loop_beats: loop,
      notes: clip.notes.filter((n) => n.beat < (loop ?? clip.length_beats)),
    };
  });
}
