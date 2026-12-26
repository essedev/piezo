// The shared song cases in contracts/songs, also run by pytest on backend/app/songs/timeline.py.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { MomentNote, MomentParam } from "@engine/piezo_engine";
import { curveSteps, songDuration, trackNotes, trackParams, type Song } from "@engine/song";
import { catalog } from "../../../test/catalog";
import { prepareSong } from "./song-player";

interface SongCase {
  name: string;
  song: Song;
  expect: {
    duration_s: number;
    notes: MomentNote[];
    params: MomentParam[];
    level: [number, number][] | null;
  };
}

const cases = (
  JSON.parse(
    readFileSync(new URL("../../../../../contracts/songs/timeline.json", import.meta.url), "utf8"),
  ) as { cases: SongCase[] }
).cases;

describe("song timeline", () => {
  for (const c of cases) {
    it(c.name, () => {
      const track = c.song.tracks[0];
      const duration = songDuration(c.song);
      expect(duration).toBe(c.expect.duration_s);
      expect(trackNotes(c.song, track)).toEqual(c.expect.notes);
      expect(trackParams(c.song, track, duration, catalog)).toEqual(c.expect.params);
      expect(track.level ? curveSteps(c.song, track.level) : null).toEqual(c.expect.level);
    });
  }
});

const lengths = JSON.parse(
  readFileSync(new URL("../../../../../contracts/songs/length.json", import.meta.url), "utf8"),
) as (Pick<Song, "length_s" | "tempo_bpm" | "length_beats"> & { frames: number })[];

it.each(lengths)("prepares $frames frames at $tempo_bpm bpm", ({ frames, ...length }) => {
  expect(prepareSong({ ...cases[0].song, ...length }, catalog, 48000).frames).toBe(frames);
});
