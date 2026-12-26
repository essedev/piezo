// A song as what the engine plays (docs/features/songs.md #From beats to the engine): each track's
// notes and parameter changes in seconds, its level steps, the song's length. Erasable
// TypeScript only. Mirrors backend/app/songs/timeline.py and the song model of
// backend/app/songs/schema.py; contracts/songs keeps the two aligned, number for number, since
// the page and the backend must hand the engine the same events.
import { glideSteps } from "./glide.ts";
import type { Patch } from "./patch.ts";
import type { Catalog, MomentNote, MomentParam, ParamSpec } from "./piezo_engine.ts";
import { unrollPatch, unrolledParams } from "./unroll.ts";

/** A step every 10 ms along a curve's ramps, as a knob turned by hand. */
export const AUTOMATION_STEP_S = 0.01;
/** Without an explicit length, a song lasts until its last note ends plus this release. */
export const DEFAULT_TAIL_S = 2.0;
/** The bottom of a track's level: silence. */
export const LEVEL_FLOOR_DB = -60;

// A bar boundary this close to a scene event's beat counts as the event's own beat.
const ON_BAR_BEATS = 1e-6;

/** A note of a clip, its beat from the clip's start. */
export interface ClipNote {
  beat: number;
  note: number;
  velocity: number;
  length_beats: number;
}

/** A stretch of a track with its notes; loop_beats repeats them until the clip ends. */
export interface Clip {
  start_beat: number;
  length_beats: number;
  notes: ClipNote[];
  loop_beats?: number | null;
}

/** A point of a curve: a value at a beat. */
export interface CurvePoint {
  beat: number;
  value: number;
}

/** A curve that turns one knob of a track's patch. */
export interface Automation {
  module: string;
  param: string;
  points: CurvePoint[];
}

/** A scene of the track's patch recalled at a beat. */
export interface SceneEvent {
  beat: number;
  scene: string;
  morph_beats?: number;
}

/** A track of a song. */
export interface SongTrack {
  id: string;
  name: string;
  patch: Patch;
  source_patch_id?: string | null;
  gain_db: number;
  pan: number;
  muted: boolean;
  clips: Clip[];
  automation: Automation[];
  scenes?: SceneEvent[];
  level?: CurvePoint[] | null;
}

/** A whole song document. */
export interface Song {
  schema_version: 1;
  tempo_bpm: number;
  meter: { beats: number; unit: number };
  length_beats: number | null;
  length_s?: number | null;
  tracks: SongTrack[];
  limiter_db?: number | null;
  // The loudness the backend's render brings the mix to; the page plays without it.
  loudness_target?: number | null;
}

/** A time in beats as seconds, at the song's tempo. */
export function seconds(song: Pick<Song, "tempo_bpm">, beats: number): number {
  return (beats * 60.0) / song.tempo_bpm;
}

/** The length of a bar in quarter notes, the song's beats. */
export function barBeats(song: Pick<Song, "meter">): number {
  return (song.meter.beats * 4) / song.meter.unit;
}

/** Every note a clip plays, from its start, each cut where its time ends: the clip's end, or
 * the end of its turn of the loop. */
export function playedNotes(clip: Clip): ClipNote[] {
  const span = clip.loop_beats ?? clip.length_beats;
  const turns = Math.ceil(clip.length_beats / span - 1e-9);
  const played: ClipNote[] = [];
  for (let turn = 0; turn < turns; turn++) {
    const start = turn * span;
    const end = Math.min(start + span, clip.length_beats);
    for (const n of clip.notes) {
      const beat = start + n.beat;
      if (beat >= end) continue;
      played.push({ ...n, beat, length_beats: Math.min(n.length_beats, end - beat) });
    }
  }
  return played;
}

function ends(clip: Clip): number[] {
  // Without a loop, the arithmetic of the first songs: their length must not move by a sample.
  if (clip.loop_beats == null) {
    return clip.notes.map(
      (n) => clip.start_beat + Math.min(n.beat + n.length_beats, clip.length_beats),
    );
  }
  return playedNotes(clip).map((n) => clip.start_beat + n.beat + n.length_beats);
}

/** How long a song lasts, in seconds: its length, or the last note's end plus a tail. */
export function songDuration(song: Song): number {
  if (song.length_s != null) return song.length_s;
  if (song.length_beats != null) return seconds(song, song.length_beats);
  const all = song.tracks.flatMap((t) => t.clips.flatMap(ends));
  if (all.length === 0) return 0;
  return seconds(song, Math.max(...all)) + DEFAULT_TAIL_S;
}

/** The notes of a track as a moment's notes, in order of time (stable for ties). */
export function trackNotes(song: Song, track: SongTrack): MomentNote[] {
  const notes = track.clips.flatMap((clip) =>
    playedNotes(clip).map((n) => ({
      time_s: seconds(song, clip.start_beat + n.beat),
      note: n.note,
      velocity: n.velocity,
      duration_s: seconds(song, n.length_beats),
    })),
  );
  return notes
    .filter((n) => song.length_s == null || n.time_s < song.length_s)
    .sort((a, b) => a.time_s - b.time_s);
}

type Step = [number, number];

function ramp(start: number, end: number, before: number, after: number): Step[] {
  if (after === before) return [];
  const count = Math.ceil((end - start) / AUTOMATION_STEP_S);
  const steps: Step[] = [];
  for (let k = 1; k <= count; k++) {
    steps.push([start + (end - start) * (k / count), before + (after - before) * (k / count)]);
  }
  return steps;
}

/** The steps of a curve, [time in seconds, value]: the first value from the start, one step
 * every AUTOMATION_STEP_S along its ramps, one at each jump. */
export function curveSteps(song: Song, points: CurvePoint[]): Step[] {
  const steps: Step[] = [[0.0, points[0].value]];
  for (let i = 0; i + 1 < points.length; i++) {
    const before = points[i];
    const after = points[i + 1];
    const start = seconds(song, before.beat);
    const end = seconds(song, after.beat);
    if (end === start || after.value === before.value) {
      // A jump, or a flat stretch: one step where the next value starts.
      if (after.value !== steps[steps.length - 1][1]) steps.push([end, after.value]);
      continue;
    }
    steps.push(...ramp(start, end, before.value, after.value));
  }
  return steps;
}

/** The parameter changes of a track's curves and scene events before durationS, in order of
 * time. Without scene events they are the curves' own steps on the patch's knobs; with them,
 * every change is on the unrolled patch's knobs. */
export function trackParams(
  song: Song,
  track: SongTrack,
  durationS: number,
  catalog: Catalog,
): MomentParam[] {
  const changes =
    track.scenes && track.scenes.length > 0
      ? withScenes(song, track, catalog)
      : track.automation.flatMap((curve) =>
          curveSteps(song, curve.points).map(([time_s, value]) => ({
            time_s,
            module: curve.module,
            param: curve.param,
            value,
          })),
        );
  return changes.filter((c) => c.time_s < durationS).sort((a, b) => a.time_s - b.time_s);
}

// The steps of a take from the value its knob has when it starts.
type Steps = (current: number) => Step[];

interface Take {
  startS: number;
  order: number;
  steps: Steps;
}

const keyOf = (module: string, param: string) => `${module}\t${param}`;

function withScenes(song: Song, track: SongTrack, catalog: Catalog): MomentParam[] {
  const patch = track.patch;
  const knobs = new Map<
    string,
    { module: string; param: string; spec: ParamSpec; value: number }
  >();
  for (const module of unrollPatch(patch, catalog).sound.modules) {
    const spec = catalog.modules.find((m) => m.type === module.type);
    for (const param of spec?.params ?? []) {
      knobs.set(keyOf(module.id, param.id), {
        module: module.id,
        param: param.id,
        spec: param,
        value: module.params[param.id] ?? param.default,
      });
    }
  }
  const takes = new Map<string, Take[]>();
  const add = (key: string, take: Take) => {
    const list = takes.get(key);
    if (list) list.push(take);
    else takes.set(key, [take]);
  };
  const unrolled = (module: string, param: string, value: number): [string, number][] =>
    unrolledParams(patch, catalog, module, param, value)
      .map((c): [string, number] => [keyOf(c.module, c.param), c.value])
      .filter(([key]) => knobs.has(key));

  for (const curve of track.automation) {
    for (const [startS, steps] of curveTakes(song, curve.points)) {
      const byKnob = new Map<string, Step[]>();
      for (const [time, value] of steps) {
        for (const [key, inner] of unrolled(curve.module, curve.param, value)) {
          const list = byKnob.get(key);
          if (list) list.push([time, inner]);
          else byKnob.set(key, [[time, inner]]);
        }
      }
      for (const [key, fixed] of byKnob) add(key, { startS, order: 0, steps: () => fixed });
    }
  }
  const scenes = patch.scenes ?? {};
  (track.scenes ?? []).forEach((event, index) => {
    for (const [name, value] of Object.entries(scenes[event.scene].values)) {
      const dot = name.lastIndexOf(".");
      for (const [key, inner] of unrolled(name.slice(0, dot), name.slice(dot + 1), value)) {
        const [startS, steps] = sceneTake(song, event, knobs.get(key)!.spec, inner);
        add(key, { startS, order: 1 + index, steps });
      }
    }
  });

  const changes: MomentParam[] = [];
  for (const [key, list] of takes) {
    const knob = knobs.get(key)!;
    let current = knob.value;
    const ordered = [...list].sort((a, b) => a.startS - b.startS || a.order - b.order);
    ordered.forEach((held, i) => {
      const endS = i + 1 < ordered.length ? ordered[i + 1].startS : Infinity;
      // Another take starting at the same instant replaces it.
      if (endS <= held.startS) return;
      for (const [time, value] of held.steps(current)) {
        if (time >= endS) break;
        if (value !== current) {
          changes.push({ time_s: time, module: knob.module, param: knob.param, value });
          current = value;
        }
      }
    });
  }
  return changes;
}

function sceneTake(
  song: Song,
  event: SceneEvent,
  param: ParamSpec,
  value: number,
): [number, Steps] {
  const startS = seconds(song, event.beat);
  if (param.options && param.options.length > 0) {
    // A choice does not glide: it changes on the first beat of the next bar, or on the event's
    // own beat when that starts a bar.
    const bar = barBeats(song);
    const bars = Math.ceil(event.beat / bar - ON_BAR_BEATS);
    const at = seconds(song, bars * bar);
    return [at, () => [[at, value]]];
  }
  const durationS = seconds(song, event.morph_beats ?? 0);
  return [
    startS,
    (current) =>
      glideSteps(param, current, value, durationS).map((s): Step => [startS + s.t, s.value]),
  ];
}

// A curve as takes: from the start, the first value; from each beat with points, the last value
// on that beat and the ramp to the next beat's first point.
function curveTakes(song: Song, points: CurvePoint[]): [number, Step[]][] {
  const takes: [number, Step[]][] = [[0.0, [[0.0, points[0].value]]]];
  const beats = [...new Set(points.map((p) => p.beat))].sort((a, b) => a - b);
  beats.forEach((beat, i) => {
    const on = points.filter((p) => p.beat === beat);
    const last = on[on.length - 1];
    const start = seconds(song, beat);
    const steps: Step[] = [[start, last.value]];
    if (i + 1 < beats.length) {
      const first = points.find((p) => p.beat === beats[i + 1])!;
      steps.push(...ramp(start, seconds(song, beats[i + 1]), last.value, first.value));
    }
    takes.push([start, steps]);
  });
  return takes;
}

/** A level in dB as a factor of the samples; the bottom of the range is silence. */
export function levelFactor(db: number): number {
  return db <= LEVEL_FLOOR_DB ? 0 : 10 ** (db / 20);
}

/** The left and right factors of a track in the mix: its gain and its balance. */
export function trackGains(gainDb: number, pan: number): [number, number] {
  const gain = 10 ** (gainDb / 20);
  return [gain * Math.min(1, 1 - pan), gain * Math.min(1, 1 + pan)];
}
