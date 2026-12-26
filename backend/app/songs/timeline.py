"""A track of a song as what the engine plays: notes and parameter changes in seconds.

The rule of moments applies after this (render_moment in the engine's bindings): this module
only turns beats into seconds. A clip cuts the notes it holds at its end; an automation curve
becomes steps every AUTOMATION_STEP_S along its ramps, which the modules smooth as they do a
knob turned by hand. The page plays songs with the same rule (docs/features/songs.md).

Scene events (docs/features/scenes.md #Songs (S4)) are worked out on the unrolled patch, as a
recall in the page: each knob a scene moves glides from the value it has at that instant, its
choices change on the next bar of the song. On a knob that a curve and scenes both move,
whichever started last holds it.
"""

import itertools
import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from app.engine.catalog import Catalog, ParamSpec
from app.patch.glide import glide_steps
from app.patch.unroll import unroll_patch, unrolled_params
from app.songs.schema import Automation, SceneEvent, Song, Track

# A step every 10 ms: the knobs smooth each step over a few ms, so a ramp sounds continuous.
AUTOMATION_STEP_S = 0.01


def track_notes(song: Song, track: Track) -> list[dict[str, Any]]:
    """The notes of a track as a moment's notes, in order of time (stable for ties)."""
    notes = [
        {
            "time_s": song.seconds(clip.start_beat + n.beat),
            "note": n.note,
            "velocity": n.velocity,
            "duration_s": song.seconds(n.length_beats),
        }
        for clip in track.clips
        for n in clip.played()
        if song.length_s is None or song.seconds(clip.start_beat + n.beat) < song.length_s
    ]
    return sorted(notes, key=lambda n: n["time_s"])


# A bar boundary this close to a scene event's beat counts as the event's own beat.
_ON_BAR_BEATS = 1e-6


def track_params(
    song: Song, track: Track, duration_s: float, catalog: Catalog
) -> list[dict[str, Any]]:
    """The parameter changes of a track's curves and scene events before duration_s, in order
    of time. Without scene events they are the curves' own steps on the patch's knobs; with
    them, every change is on the unrolled patch's knobs."""
    if track.scenes:
        changes = _with_scenes(song, track, catalog)
    else:
        changes = [
            {"time_s": time_s, "module": curve.module, "param": curve.param, "value": value}
            for curve in track.automation
            for time_s, value in curve_steps(song, curve)
        ]
    return sorted((c for c in changes if c["time_s"] < duration_s), key=lambda c: c["time_s"])


# The steps of a take from the value its knob has when it starts: (time in seconds, value).
type Steps = Callable[[float], list[tuple[float, float]]]


@dataclass(frozen=True)
class _Take:
    """Something that holds a knob from `start_s` until the next take starts: a stretch of a
    curve, or a scene's glide. At the same instant the later in `order` wins."""

    start_s: float
    order: int
    steps: Steps


def _with_scenes(song: Song, track: Track, catalog: Catalog) -> list[dict[str, Any]]:
    patch = track.patch
    knobs: dict[tuple[str, str], tuple[ParamSpec, float]] = {}
    for module in unroll_patch(patch, catalog).sound["modules"]:
        spec = catalog.module(module["type"])
        for param in spec.params if spec else []:
            value = module["params"].get(param.id, param.default)
            knobs[(module["id"], param.id)] = (param, value)
    takes: dict[tuple[str, str], list[_Take]] = {}

    def unrolled(module: str, param: str, value: float) -> list[tuple[tuple[str, str], float]]:
        return [
            ((c["module"], c["param"]), c["value"])
            for c in unrolled_params(patch, catalog, module, param, value)
            if (c["module"], c["param"]) in knobs
        ]

    for curve in track.automation:
        for start_s, steps in _curve_takes(song, curve):
            by_knob: dict[tuple[str, str], list[tuple[float, float]]] = {}
            for time_s, value in steps:
                for key, inner in unrolled(curve.module, curve.param, value):
                    by_knob.setdefault(key, []).append((time_s, inner))
            for key, fixed in by_knob.items():
                takes.setdefault(key, []).append(_Take(start_s, 0, _fixed(fixed)))
    scenes = patch.scenes or {}
    for index, event in enumerate(track.scenes):
        for name, value in scenes[event.scene].values.items():
            owner, _, knob = name.rpartition(".")
            for key, inner in unrolled(owner, knob, value):
                start_s, glide = _scene_take(song, event, knobs[key][0], inner)
                takes.setdefault(key, []).append(_Take(start_s, 1 + index, glide))
    changes: list[dict[str, Any]] = []
    for key, knob_takes in takes.items():
        current = knobs[key][1]
        ordered = sorted(knob_takes, key=lambda t: (t.start_s, t.order))
        for i, held in enumerate(ordered):
            end_s = ordered[i + 1].start_s if i + 1 < len(ordered) else math.inf
            if end_s <= held.start_s:
                continue  # another take starts at the same instant and replaces it
            for time_s, value in held.steps(current):
                if time_s >= end_s:
                    break
                if value != current:
                    changes.append(
                        {"time_s": time_s, "module": key[0], "param": key[1], "value": value}
                    )
                    current = value
    return changes


def _fixed(steps: list[tuple[float, float]]) -> Steps:
    return lambda _current: steps


def _scene_take(
    song: Song, event: SceneEvent, param: ParamSpec, value: float
) -> tuple[float, Steps]:
    start_s = song.seconds(event.beat)
    if param.options:
        # A choice does not glide: it changes on the first beat of the next bar, or on the
        # event's own beat when that starts a bar.
        bar = song.meter.bar_beats()
        bars = math.ceil(event.beat / bar - _ON_BAR_BEATS)
        at = song.seconds(bars * bar)
        return at, _fixed([(at, value)])
    duration_s = song.seconds(event.morph_beats)
    return start_s, lambda current: [
        (start_s + t, v) for t, v in glide_steps(param, current, value, duration_s)
    ]


def _curve_takes(song: Song, curve: Automation) -> list[tuple[float, list[tuple[float, float]]]]:
    """A curve as takes: from the start, the first value; from each beat with points, the
    last value on that beat and the ramp to the next beat's first point."""
    points = curve.points
    takes = [(0.0, [(0.0, points[0].value)])]
    beats = sorted({p.beat for p in points})
    for beat, after in itertools.zip_longest(beats, beats[1:]):
        last = [p for p in points if p.beat == beat][-1]
        start = song.seconds(beat)
        steps = [(start, last.value)]
        if after is not None:
            first = next(p for p in points if p.beat == after)
            steps += _ramp(start, song.seconds(after), last.value, first.value)
        takes.append((start, steps))
    return takes


def _ramp(start: float, end: float, before: float, after: float) -> list[tuple[float, float]]:
    """The steps from `before` at `start` to `after` at `end`, the first after `start`."""
    if after == before:
        return []
    count = math.ceil((end - start) / AUTOMATION_STEP_S)
    return [
        (start + (end - start) * (k / count), before + (after - before) * (k / count))
        for k in range(1, count + 1)
    ]


def curve_steps(song: Song, curve: Automation) -> list[tuple[float, float]]:
    """The steps of a curve, (time in seconds, value): the first value from the start, one step
    every AUTOMATION_STEP_S along its ramps, one at each jump."""
    points = curve.points
    steps = [(0.0, points[0].value)]
    for before, after in itertools.pairwise(points):
        start, end = song.seconds(before.beat), song.seconds(after.beat)
        if end == start or after.value == before.value:
            # A jump, or a flat stretch: one step where the next value starts.
            if after.value != steps[-1][1]:
                steps.append((end, after.value))
            continue
        steps += _ramp(start, end, before.value, after.value)
    return steps
