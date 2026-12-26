"""The cue sheet of a video (the bridge with a video tool, docs/features/drafts.md): where
its cuts and accents fall, in frames at a frame rate. The tool exports it in a generic format;
piezo takes it as part of a round's intent and checks a render's onsets against it.
"""

import math
from bisect import bisect_left
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_CUES = 200
# The kind of cue the music must hit; the others (cuts, markers) are reported, not judged.
ACCENT = "accent"
# The tempos fit_tempo tries, and its step.
TEMPO_RANGE = (60.0, 180.0)
TEMPO_STEP = 0.1
# How finely fit_tempo shifts the grid, in steps of a grid unit.
PHASE_STEPS = 100


class Cue(BaseModel):
    """A point of the video: its frame, what it is (an accent the music should hit, a cut
    between scenes, or anything else the tool names) and a label."""

    model_config = ConfigDict(extra="forbid")

    # A frame may fall between two: a cut's accent is often half a frame in.
    frame: Annotated[float, Field(ge=0)]
    kind: Annotated[str, Field(min_length=1, max_length=20)]
    label: Annotated[str, Field(max_length=60)] = ""


class CueSheet(BaseModel):
    """The cues of a composition: frames per second, length in frames, cues in order."""

    model_config = ConfigDict(extra="forbid")

    fps: Annotated[float, Field(gt=0, le=240)]
    frames: Annotated[int, Field(ge=1)]
    cues: Annotated[list[Cue], Field(max_length=MAX_CUES)] = []

    @model_validator(mode="after")
    def _within(self) -> CueSheet:
        for cue in self.cues:
            if cue.frame > self.frames:
                raise ValueError(f"cue at frame {cue.frame} is past the end ({self.frames})")
        return self

    def seconds(self, frame: float) -> float:
        """A frame as seconds from the start."""
        return frame / self.fps

    def duration_s(self) -> float:
        """How long the video lasts."""
        return self.frames / self.fps


def onset_check(
    sheet: CueSheet, onset_times_s: list[float], tolerance_ms: float | None = None
) -> dict[str, Any]:
    """Each cue with the onset of the render closest to it and how far, in ms (positive: the
    sound comes late), and whether every accent lands within the tolerance, half a frame
    unless given."""
    tolerance = tolerance_ms if tolerance_ms is not None else 500.0 / sheet.fps
    onsets = sorted(onset_times_s)
    checked = []
    worst: float | None = None
    for cue in sheet.cues:
        at = sheet.seconds(cue.frame)
        nearest = _nearest(onsets, at)
        offset = None if nearest is None else round((nearest - at) * 1000.0, 1)
        if cue.kind == ACCENT:
            miss = math.inf if offset is None else abs(offset)
            worst = miss if worst is None else max(worst, miss)
        checked.append(
            {
                "frame": cue.frame,
                "time_s": round(at, 4),
                "kind": cue.kind,
                "label": cue.label,
                "onset_s": nearest,
                "offset_ms": offset,
            }
        )
    return {
        "tolerance_ms": round(tolerance, 1),
        "accents_within": None if worst is None else worst <= tolerance,
        "worst_accent_ms": None if worst is None or math.isinf(worst) else worst,
        "cues": checked,
    }


def _nearest(sorted_times: list[float], at: float) -> float | None:
    if not sorted_times:
        return None
    i = bisect_left(sorted_times, at)
    around = sorted_times[max(0, i - 1) : i + 1]
    return min(around, key=lambda t: abs(t - at))


def fit_tempo(
    sheet: CueSheet,
    *,
    low_bpm: float = TEMPO_RANGE[0],
    high_bpm: float = TEMPO_RANGE[1],
    subdivision: int = 1,
    free_phase: bool = True,
    best: int = 5,
) -> list[dict[str, Any]]:
    """The tempos that put the accents closest to a beat (or to a 1/subdivision of a beat): the
    worst accent's distance in ms first, then the mean. A song counts beats from 0, but its notes
    may sit anywhere: with `free_phase` the grid may be shifted by `phase_beats` (write the
    music at phase_beats + k), which is what lets a tempo fit accents that do not start on 0.
    Each comes with the position of every accent in beats from the song's start."""
    accents = [sheet.seconds(c.frame) for c in sheet.cues if c.kind == ACCENT]
    if not accents:
        return []
    found = []
    phases = [i / PHASE_STEPS for i in range(PHASE_STEPS)] if free_phase else [0.0]
    steps = round((high_bpm - low_bpm) / TEMPO_STEP)
    for i in range(steps + 1):
        bpm = round(low_bpm + i * TEMPO_STEP, 1)
        units = [t * bpm / 60.0 * subdivision for t in accents]
        grid_ms = 60_000.0 / bpm / subdivision
        best_fit: tuple[float, float, float] | None = None
        for phase in phases:
            misses = [abs(u - phase - round(u - phase)) * grid_ms for u in units]
            fit = (max(misses), sum(misses) / len(misses), phase)
            if best_fit is None or fit < best_fit:
                best_fit = fit
        assert best_fit is not None
        found.append((best_fit[0], best_fit[1], bpm, best_fit[2] / subdivision))
    found.sort()
    return [
        {
            "tempo_bpm": bpm,
            "phase_beats": round(phase, 3),
            "worst_ms": round(worst, 1),
            "mean_ms": round(mean, 1),
            "accent_beats": [round(t * bpm / 60.0, 3) for t in accents],
        }
        for worst, mean, bpm, phase in found[:best]
    ]
