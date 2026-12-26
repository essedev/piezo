"""The cue sheet of a video (the bridge with a video tool, docs/features/drafts.md): where
its cuts and accents fall, in frames at a frame rate. The tool exports it in a generic format;
piezo takes it as part of a round's intent and checks a render's onsets against it.
"""

import math
from bisect import bisect_left
from collections.abc import Mapping, Sequence
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_CUES = 200
# The kinds of cue the music should hit. A sheet with accents is judged on them, its cuts only
# reported: a video tool marks every cut, and not each one wants a hit.
ACCENT = "accent"
CUT = "cut"
HITS = (ACCENT, CUT)
# A sheet written in seconds counts frames at this rate.
DEFAULT_FPS = 30.0
# Closer than this, two tempos are the same proposal.
DISTINCT_TEMPO = 0.03
# The tempos fit_tempo tries, and its step.
TEMPO_RANGE = (60.0, 180.0)
TEMPO_STEP = 0.1
# How finely fit_tempo shifts the grid, in steps of a grid unit.
PHASE_STEPS = 100


class Cue(BaseModel):
    """A point of the video: its frame, what it is (an accent, a cut, or a marker of any other
    name) and a label."""

    model_config = ConfigDict(extra="forbid")

    # A frame may fall between two: a cut's accent is often half a frame in.
    frame: Annotated[float, Field(ge=0)]
    kind: Annotated[str, Field(min_length=1, max_length=20)]
    label: Annotated[str, Field(max_length=60)] = ""


class CueSheet(BaseModel):
    """The cues of a composition: frames per second, length in frames, cues in order."""

    model_config = ConfigDict(extra="forbid")

    fps: Annotated[float, Field(gt=0, le=240)]
    # Whole for a video tool; a length given in seconds may end between two frames.
    frames: Annotated[float, Field(gt=0)]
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


class CueInput(BaseModel):
    """A point of the video, by its time in seconds or by its frame."""

    model_config = ConfigDict(extra="forbid")

    time_s: Annotated[float | None, Field(ge=0, description="When, in seconds.")] = None
    frame: Annotated[float | None, Field(ge=0, description="Or when, in frames.")] = None
    kind: Annotated[
        str,
        Field(
            min_length=1,
            max_length=20,
            description='"accent", what the music must hit; "cut", a change of scene; anything '
            "else is a marker, reported and never fitted.",
        ),
    ] = ACCENT
    label: Annotated[str, Field(max_length=60, description="What happens there.")] = ""


class CueSheetInput(BaseModel):
    """The cues of a video as a client writes them: in seconds, or in frames with the fps."""

    model_config = ConfigDict(extra="forbid")

    cues: Annotated[list[CueInput], Field(min_length=1, max_length=MAX_CUES)]
    length_s: Annotated[
        float | None, Field(gt=0, description="How long the video lasts; or pass frames.")
    ] = None
    frames: Annotated[int | None, Field(ge=1)] = None
    fps: Annotated[float, Field(gt=0, le=240)] = DEFAULT_FPS

    @model_validator(mode="after")
    def _one_time_each(self) -> CueSheetInput:
        if any((c.time_s is None) == (c.frame is None) for c in self.cues):
            raise ValueError("give every cue either time_s or frame")
        if self.frames is not None and self.length_s is not None:
            raise ValueError("give the length either as length_s or as frames")
        self.sheet()
        return self

    def sheet(self) -> CueSheet:
        """The same cues in frames, as piezo keeps them."""

        def frame_at(time_s: float) -> float:
            # Not to a whole frame: the song takes its exact length from here, to the sample. The
            # rounding only hides the last digits of the product.
            return round(time_s * self.fps, 9)

        cues = [
            Cue(
                frame=c.frame if c.frame is not None else frame_at(c.time_s or 0),
                kind=c.kind,
                label=c.label,
            )
            for c in self.cues
        ]
        if self.frames is not None:
            frames: float = self.frames
        elif self.length_s is not None:
            frames = frame_at(self.length_s)
        else:
            frames = max(1, math.ceil(max(c.frame for c in cues)))
        return CueSheet(fps=self.fps, frames=frames, cues=cues)


def judged_kind(sheet: CueSheet) -> str:
    """The kind of cue a render is judged on: the accents, or the cuts of a sheet without any."""
    return ACCENT if any(c.kind == ACCENT for c in sheet.cues) else CUT


def onset_check(
    sheet: CueSheet,
    onset_times_s: list[float],
    tolerance_ms: float | None = None,
    tracks: Mapping[str, list[float]] | None = None,
) -> dict[str, Any]:
    """Each cue with the onset of the render closest to it and how far, in ms (positive: the
    sound comes late), and whether every accent lands within the tolerance, half a frame
    unless given. With the onsets of the `tracks`, each cue also names those that start there: on
    a steady beat the mix always has something near, a track says what."""
    tolerance = tolerance_ms if tolerance_ms is not None else 500.0 / sheet.fps
    onsets = sorted(onset_times_s)
    judged = judged_kind(sheet)
    checked = []
    worst: float | None = None
    for cue in sheet.cues:
        at = sheet.seconds(cue.frame)
        nearest = _nearest(onsets, at)
        offset = None if nearest is None else round((nearest - at) * 1000.0, 1)
        if cue.kind == judged:
            miss = math.inf if offset is None else abs(offset)
            worst = miss if worst is None else max(worst, miss)
        entry = {
            "frame": cue.frame,
            "time_s": round(at, 4),
            "kind": cue.kind,
            "label": cue.label,
            "onset_s": nearest,
            "offset_ms": offset,
        }
        if tracks is not None:
            entry["tracks"] = [
                track
                for track, starts in tracks.items()
                if any(abs(t - at) * 1000.0 <= tolerance for t in starts)
            ]
        checked.append(entry)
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
    kinds: Sequence[str] = HITS,
    best: int = 5,
) -> list[dict[str, Any]]:
    """The tempos that put the accents and the cuts (`kinds`) closest to a beat (or to a
    1/subdivision of a beat): the worst cue's distance in ms first, then the mean, each tempo
    clearly different from the ones before it. A song counts beats from 0, but its notes
    may sit anywhere: with `free_phase` the grid may be shifted by `phase_beats` (write the
    music at phase_beats + k), which is what lets a tempo fit accents that do not start on 0.
    Each comes with the position of every cue it fitted in beats from the song's start."""
    accents = [sheet.seconds(c.frame) for c in sheet.cues if c.kind in kinds]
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
    distinct: list[tuple[float, float, float, float]] = []
    for candidate in found:
        if len(distinct) == best:
            break
        if all(abs(candidate[2] - other[2]) > DISTINCT_TEMPO * other[2] for other in distinct):
            distinct.append(candidate)
    return [
        {
            "tempo_bpm": bpm,
            "phase_beats": round(phase, 3),
            "worst_ms": round(worst, 1),
            "mean_ms": round(mean, 1),
            "cue_beats": [round(t * bpm / 60.0, 3) for t in accents],
        }
        for worst, mean, bpm, phase in distinct
    ]
