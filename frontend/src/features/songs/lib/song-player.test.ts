// The song worklet's way of playing a track, block by block, against the engine's own render of
// the same moment: the page must hear what the backend renders.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PiezoEngine, ENGINE_IMPORTS } from "@engine/piezo_engine";
import { unrollPatch, unrolledParams } from "@engine/unroll";
import { songDuration, trackNotes, trackParams, type Song } from "@engine/song";
import { TrackPlayer } from "../../../audio/song-track";
import { catalog, engineModule } from "../../../test/catalog";
import { prepareSong } from "./song-player";

const RATE = 48000;
const QUANTUM = 128;

const cases = (
  JSON.parse(
    readFileSync(new URL("../../../../../contracts/songs/timeline.json", import.meta.url), "utf8"),
  ) as { cases: { name: string; song: Song }[] }
).cases;

// What the worklet does with one track, quantum after quantum, without the mix.
function played(song: Song): [Float32Array, Float32Array] {
  const prepared = prepareSong(song, catalog, RATE);
  const track = { ...prepared.tracks[0], left: 1, right: 1, level: new Float64Array() };
  const player = new TrackPlayer(engineModule, track, RATE);
  const left = new Float32Array(prepared.frames);
  const right = new Float32Array(prepared.frames);
  for (let now = 0; now < prepared.frames; now += QUANTUM) {
    const frames = Math.min(QUANTUM, prepared.frames - now);
    player.queue(now + QUANTUM);
    const rendered = player.engine.render(frames) as [Float32Array, Float32Array];
    left.set(rendered[0].subarray(0, frames), now);
    right.set(rendered[1].subarray(0, frames), now);
  }
  return [left, right];
}

// The engine's render of the same track, as the backend asks for it.
function rendered(song: Song): [Float32Array, Float32Array] {
  const track = song.tracks[0];
  const duration = songDuration(song);
  const params = trackParams(song, track, duration, catalog).flatMap((p) =>
    unrolledParams(track.patch, catalog, p.module, p.param, p.value).map((c) => ({
      time_s: p.time_s,
      ...c,
    })),
  );
  const engine = new PiezoEngine(new WebAssembly.Instance(engineModule, ENGINE_IMPORTS), RATE);
  return engine.renderMoment(
    unrollPatch(track.patch, catalog).sound,
    trackNotes(song, track),
    duration,
    params,
  );
}

describe("a song played in the page", () => {
  for (const c of cases.filter((x) => !x.name.startsWith("a level curve"))) {
    it(`sounds as the engine renders it: ${c.name}`, () => {
      const [left, right] = played(c.song);
      const [expectedLeft, expectedRight] = rendered(c.song);
      expect(left).toEqual(expectedLeft);
      expect(right).toEqual(expectedRight);
      expect(left.some((x) => x !== 0)).toBe(true);
    });
  }

  it("mixes the tracks by gain, balance and level, and leaves the muted ones out", () => {
    const base = cases[0].song;
    const song: Song = {
      ...base,
      tracks: [
        { ...base.tracks[0], id: "a", gain_db: -6, pan: 0.5, level: [{ beat: 0, value: -60 }] },
        { ...base.tracks[0], id: "b", muted: true },
      ],
    };
    const prepared = prepareSong(song, catalog, RATE);
    expect(prepared.tracks).toHaveLength(1);
    const [track] = prepared.tracks;
    expect(track.left).toBeCloseTo(0.5012 * 0.5, 4);
    expect(track.right).toBeCloseTo(0.5012, 4);
    // Level at the floor from the start: silence, whatever the engine plays.
    const player = new TrackPlayer(engineModule, track, RATE);
    const out = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
    player.queue(QUANTUM);
    player.mix(player.engine.render(QUANTUM) as [Float32Array, Float32Array], out, 0, QUANTUM);
    expect(out[0].every((x) => x === 0)).toBe(true);
  });
});
