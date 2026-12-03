import { describe, expect, it } from "vitest";
import type { Patch } from "@engine/patch";
import {
  addClip,
  addTrack,
  emptySong,
  freeTrackId,
  removeClip,
  setClipBars,
  setClipLoop,
  toggleNote,
} from "./edit";

const patch = { schema_version: 4, modules: [], cables: [], layout: { modules: {} } } as Patch;

describe("writing a song by hand", () => {
  it("names tracks after their patch, free in the song", () => {
    let song = addTrack(emptySong(), "Basso acido", patch, "p1");
    song = addTrack(song, "Basso acido", patch, "p1");
    expect(song.tracks.map((t) => t.id)).toEqual(["basso-acido", "basso-acido-2"]);
    expect(song.tracks[0].source_patch_id).toBe("p1");
    expect(freeTrackId(song, "Città 2")).toBe("citta-2");
    expect(freeTrackId(song, "  ")).toBe("traccia");
  });

  it("adds a clip of a bar from the bar clicked, or opens the one already there", () => {
    const song = addTrack(emptySong(), "A", patch, null);
    const first = addClip(song, "a", 5.5);
    expect(first.song.tracks[0].clips).toEqual([{ start_beat: 4, length_beats: 4, notes: [] }]);
    expect(first.index).toBe(0);
    const again = addClip(first.song, "a", 7);
    expect(again.song).toBe(first.song);
    expect(again.index).toBe(0);
    expect(removeClip(again.song, "a", 0).tracks[0].clips).toEqual([]);
  });

  it("toggles notes on the grid, inside the clip or its loop only", () => {
    let song = addClip(addTrack(emptySong(), "A", patch, null), "a", 0).song;
    song = toggleNote(song, "a", 0, 0.5, 60);
    song = toggleNote(song, "a", 0, 0, 64);
    expect(song.tracks[0].clips[0].notes).toEqual([
      { beat: 0, note: 64, velocity: 0.8, length_beats: 0.25 },
      { beat: 0.5, note: 60, velocity: 0.8, length_beats: 0.25 },
    ]);
    song = toggleNote(song, "a", 0, 0.5, 60);
    expect(song.tracks[0].clips[0].notes).toHaveLength(1);
    expect(toggleNote(song, "a", 0, 4, 60).tracks[0].clips[0].notes).toHaveLength(1);
  });

  it("a shorter clip or a loop takes away the notes past it", () => {
    let song = addClip(addTrack(emptySong(), "A", patch, null), "a", 0).song;
    song = setClipBars(song, "a", 0, 2);
    song = toggleNote(song, "a", 0, 6, 60);
    song = toggleNote(song, "a", 0, 0.5, 62);
    expect(song.tracks[0].clips[0].length_beats).toBe(8);
    const looped = setClipLoop(song, "a", 0, 2);
    expect(looped.tracks[0].clips[0].loop_beats).toBe(2);
    expect(looped.tracks[0].clips[0].notes.map((n) => n.beat)).toEqual([0.5]);
    const shorter = setClipBars(song, "a", 0, 1);
    expect(shorter.tracks[0].clips[0].notes.map((n) => n.beat)).toEqual([0.5]);
    expect(setClipLoop(looped, "a", 0, null).tracks[0].clips[0].loop_beats).toBeNull();
  });
});
