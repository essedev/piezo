"""Measures over time: a render cut into segments (a bar, a beat, a few seconds), each with its
level, brightness and onsets, and the features of a window of it.

A single number for a whole piece hides where its structure gives way or whether an attack
lands on a cue: the curve shows it segment by segment. Built on the same short spectra and
onsets as the features (app/render/features.py), so a segment measures like a render of it
would, apart from the edges.
"""

from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from app.render.features import measure
from app.render.rhythm import envelope, onsets
from app.render.spectrum import SHORT_FRAME, SHORT_HOP, db, short_spectra

# More segments than this is a curve nobody reads: ten minutes of beats at 240 BPM.
MAX_SEGMENTS = 2400
# Below this a segment holds less than one short frame.
MIN_SEGMENT_S = 0.05


class InvalidWindow(ValueError):
    """A window or a segment length that does not fit the render; the message is English."""


@dataclass(frozen=True)
class Segment:
    """A stretch of a render, from start_s to end_s, with its label for the reader."""

    start_s: float
    end_s: float
    label: dict[str, Any]


def even_segments(start_s: float, end_s: float, every_s: float) -> list[Segment]:
    """Segments of every_s seconds from start_s, the last one cut at end_s."""
    if every_s < MIN_SEGMENT_S:
        raise InvalidWindow(f"segments must be at least {MIN_SEGMENT_S} s long")
    count = int(np.ceil((end_s - start_s) / every_s - 1e-9))
    if count > MAX_SEGMENTS:
        raise InvalidWindow(f"{count} segments: at most {MAX_SEGMENTS}, make them longer")
    return [
        Segment(
            start_s + i * every_s,
            min(end_s, start_s + (i + 1) * every_s),
            {"index": i},
        )
        for i in range(count)
    ]


def beat_segments(
    start_beat: float, end_beat: float, every_beats: float, tempo_bpm: float, bar_beats: float
) -> list[Segment]:
    """Segments of every_beats beats from start_beat, labelled with their beat and bar (1-based,
    as musicians count), at tempo_bpm with bar_beats beats in a bar."""
    beat_s = 60.0 / tempo_bpm
    if every_beats * beat_s < MIN_SEGMENT_S:
        raise InvalidWindow(f"segments must be at least {MIN_SEGMENT_S} s long")
    count = int(np.ceil((end_beat - start_beat) / every_beats - 1e-9))
    if count > MAX_SEGMENTS:
        raise InvalidWindow(f"{count} segments: at most {MAX_SEGMENTS}, make them longer")
    segments = []
    for i in range(count):
        beat = start_beat + i * every_beats
        end = min(end_beat, beat + every_beats)
        segments.append(
            Segment(
                beat * beat_s,
                end * beat_s,
                {"beat": round(beat, 4), "bar": int(beat // bar_beats + 1e-9) + 1},
            )
        )
    return segments


def curve(
    left: NDArray[np.floating[Any]],
    right: NDArray[np.floating[Any]],
    sample_rate: float,
    segments: list[Segment],
) -> list[dict[str, Any]]:
    """Each segment with rms_dbfs, peak_dbfs, centroid_hz (None when silent) and onsets."""
    mono = (left.astype(np.float64) + right.astype(np.float64)) / 2.0
    short = short_spectra(mono, sample_rate)
    frame_starts = np.arange(len(short.rms)) * SHORT_HOP / sample_rate
    frame_ends = frame_starts + SHORT_FRAME / sample_rate
    frame_centres = (frame_starts + frame_ends) / 2
    env, step = envelope(mono, sample_rate)
    starts = onsets(env, step)
    totals = short.power.sum(axis=1)
    centroids = (short.power * short.freqs).sum(axis=1) / np.maximum(totals, 1e-30)
    sounding = short.sounding
    points = []
    for segment in segments:
        a = max(0, round(segment.start_s * sample_rate))
        b = min(len(mono), round(segment.end_s * sample_rate))
        both = [c[a:b].astype(np.float64) for c in (left, right)]
        if b > a:
            rms = float(np.sqrt(sum(float(np.mean(np.square(c))) for c in both) / 2))
            peak = max(float(np.max(np.abs(c))) for c in both)
        else:
            rms = peak = 0.0
        # Frames wholly inside the segment, so a sound next door does not color it; a segment
        # shorter than a frame takes the frames centred in it.
        inside = (frame_starts >= segment.start_s) & (frame_ends <= segment.end_s)
        if not inside.any():
            inside = (frame_centres >= segment.start_s) & (frame_centres < segment.end_s)
        inside &= sounding
        weights = totals[inside]
        centroid = (
            round(float((centroids[inside] * weights).sum() / weights.sum()), 1)
            if weights.sum() > 0
            else None
        )
        count = int(np.count_nonzero((starts >= segment.start_s) & (starts < segment.end_s)))
        points.append(
            {
                **segment.label,
                "start_s": round(segment.start_s, 3),
                "rms_dbfs": round(float(db(rms)), 1),
                "peak_dbfs": round(float(db(peak)), 1),
                "centroid_hz": centroid,
                "onsets": count,
            }
        )
    return points


def levels(
    left: NDArray[np.floating[Any]],
    right: NDArray[np.floating[Any]],
    sample_rate: float,
    segments: list[Segment],
) -> list[float]:
    """The RMS level of each segment in dBFS: the compact curve of a track in a song."""
    out = []
    for segment in segments:
        a = max(0, round(segment.start_s * sample_rate))
        b = min(len(left), round(segment.end_s * sample_rate))
        if b <= a:
            out.append(round(float(db(0.0)), 1))
            continue
        mean_square = sum(
            float(np.mean(np.square(c[a:b].astype(np.float64)))) for c in (left, right)
        )
        out.append(round(float(db(np.sqrt(mean_square / 2))), 1))
    return out


def window_features(
    left: NDArray[np.floating[Any]],
    right: NDArray[np.floating[Any]],
    sample_rate: float,
    start_s: float,
    end_s: float,
    *,
    tempo_bpm: float | None = None,
) -> dict[str, Any]:
    """The features of the samples from start_s to end_s, as if that were the whole render;
    onset times stay relative to the start of the render."""
    total_s = len(left) / sample_rate
    if start_s >= total_s:
        raise InvalidWindow(f"the window starts after the end of the render ({total_s:.3f} s)")
    if not 0 <= start_s < end_s:
        raise InvalidWindow("the window needs 0 <= start < end")
    a = round(start_s * sample_rate)
    b = min(len(left), round(end_s * sample_rate))
    features = measure(left[a:b], right[a:b], sample_rate, tempo_bpm=tempo_bpm)
    attack = features["attack"]
    attack["onset_times_s"] = [round(t + a / sample_rate, 3) for t in attack["onset_times_s"]]
    return features
