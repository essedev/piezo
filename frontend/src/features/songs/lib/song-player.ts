// A song made ready for the song worklet (docs/features/songs.md #The page (P5)): each track that
// plays as its unrolled patch and its events in samples, as the backend hands them to the
// engine (app/render/engine.py), plus its gains and level steps for the mix.
import type { Catalog } from "@engine/piezo_engine";
import { framesOf, momentEvents } from "@engine/piezo_engine";
import { unrollPatch, unrolledParams } from "@engine/unroll";
import {
  curveSteps,
  levelFactor,
  songDuration,
  trackGains,
  trackNotes,
  trackParams,
  type Song,
} from "@engine/song";
import { SongEvent, type SongWorkletTrack } from "../../../audio/song-track";

/** The song as the worklet plays it: its tracks and its length in samples. */
export interface PreparedSong {
  tracks: SongWorkletTrack[];
  frames: number;
}

/** The tracks that play (not muted), ready for the worklet at `sampleRate`. */
export function prepareSong(song: Song, catalog: Catalog, sampleRate: number): PreparedSong {
  const duration = songDuration(song);
  const frames = framesOf(duration, sampleRate);
  const tracks = song.tracks
    .filter((track) => !track.muted)
    .map((track): SongWorkletTrack => {
      const sound = unrollPatch(track.patch, catalog).sound;
      const index = new Map(sound.modules.map((m, i) => [m.id, i]));
      // Changes on the patch's knobs become changes of the unrolled patch, as the backend does.
      const params = trackParams(song, track, duration, catalog).flatMap((p) =>
        unrolledParams(track.patch, catalog, p.module, p.param, p.value).map((c) => ({
          time_s: p.time_s,
          ...c,
        })),
      );
      const events = momentEvents(trackNotes(song, track), sampleRate, params).filter(
        (e) => e.sample < frames,
      );
      const packed = new Float64Array(events.length * 5);
      events.forEach((e, i) => {
        const at = i * 5;
        packed[at] = e.sample;
        if ("module" in e) {
          const module = sound.modules[index.get(e.module)!];
          const spec = catalog.modules.find((s) => s.type === module.type)!;
          packed[at + 1] = SongEvent.Param;
          packed[at + 2] = index.get(e.module)!;
          packed[at + 3] = spec.params.findIndex((p) => p.id === e.param);
          packed[at + 4] = e.value;
        } else {
          packed[at + 1] = e.on ? SongEvent.NoteOn : SongEvent.NoteOff;
          packed[at + 2] = e.note;
          packed[at + 3] = e.velocity;
        }
      });
      const steps = track.level ? curveSteps(song, track.level) : [];
      const level = new Float64Array(steps.length * 2);
      steps.forEach(([time, db], i) => {
        level[i * 2] = framesOf(time, sampleRate);
        level[i * 2 + 1] = levelFactor(db);
      });
      const [left, right] = trackGains(track.gain_db, track.pan);
      return { sound, events: packed, left, right, level };
    });
  return { tracks, frames };
}
