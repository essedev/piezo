"""A track of a song as what the engine plays: notes and parameter changes in seconds.

The rule of moments applies after this (render_moment in the engine's bindings): this module
only turns beats into seconds. A clip cuts the notes it holds at its end; an automation curve
becomes steps every AUTOMATION_STEP_S along its ramps, which the modules smooth as they do a
knob turned by hand. The page will play songs with the same rule (docs/features/songs.md).
"""

import itertools
import math
from typing import Any

from app.songs.schema import Automation, Song, Track

# A step every 10 ms: the knobs smooth each step over a few ms, so a ramp sounds continuous.
AUTOMATION_STEP_S = 0.01


def track_notes(song: Song, track: Track) -> list[dict[str, Any]]:
    """The notes of a track as a moment's notes, in order of time (stable for ties)."""
    notes = [
        {
            "time_s": song.seconds(clip.start_beat + n.beat),
            "note": n.note,
            "velocity": n.velocity,
            "duration_s": song.seconds(min(n.length_beats, clip.length_beats - n.beat)),
        }
        for clip in track.clips
        for n in clip.notes
    ]
    return sorted(notes, key=lambda n: n["time_s"])


def track_params(song: Song, track: Track, duration_s: float) -> list[dict[str, Any]]:
    """The parameter changes of a track's curves before duration_s, in order of time."""
    changes = [
        {"time_s": time_s, "module": curve.module, "param": curve.param, "value": value}
        for curve in track.automation
        for time_s, value in _steps(song, curve)
        if time_s < duration_s
    ]
    return sorted(changes, key=lambda c: c["time_s"])


def _steps(song: Song, curve: Automation) -> list[tuple[float, float]]:
    points = curve.points
    steps = [(0.0, points[0].value)]
    for before, after in itertools.pairwise(points):
        start, end = song.seconds(before.beat), song.seconds(after.beat)
        if end == start or after.value == before.value:
            # A jump, or a flat stretch: one step where the next value starts.
            if after.value != steps[-1][1]:
                steps.append((end, after.value))
            continue
        count = math.ceil((end - start) / AUTOMATION_STEP_S)
        for k in range(1, count + 1):
            fraction = k / count
            value = before.value + (after.value - before.value) * fraction
            steps.append((start + (end - start) * fraction, value))
    return steps
