"""The audio features of a render: what the sound measures, in units a person can check.

Level, brightness, roughness, attack, register, mode and tempo, measured on the mix of the two
channels at the render's sample rate. Every value carries its unit in its name (dbfs, hz, ms,
midi, bpm) or is a documented ratio; docs/features/moments.md#Features explains each one. No
mapping to valence and arousal here: that is M7's, on top of these numbers.

Bump FEATURES_VERSION whenever a value changes meaning or computation, so stored features of
an older version can be told apart and recomputed from the stored audio.
"""

from typing import Any

import numpy as np
from numpy.typing import NDArray

from app.render.harmony import key, register
from app.render.rhythm import rhythm
from app.render.roughness import roughness
from app.render.spectrum import (
    Floats,
    ShortSpectra,
    db,
    long_peaks,
    short_spectra,
)

# 2: attack.onset_times_s, where each sound starts.
# 3: onsets no longer read the wave of a low note as new sounds.
FEATURES_VERSION = 3
# The output module clips at full scale: a sample this close to it was clipped.
CLIP_LEVEL = 0.999
ROLLOFF_SHARE = 0.85


def measure(
    left: NDArray[np.floating[Any]],
    right: NDArray[np.floating[Any]],
    sample_rate: float,
    *,
    note_starts: list[float] | None = None,
    tempo_bpm: float | None = None,
) -> dict[str, Any]:
    """Every feature of a stereo signal, as JSON.

    `note_starts` are the times the user's notes start, when a keyboard of the patch hears
    them; `tempo_bpm` is the moment's own tempo, if it has one.
    """
    mono = (left.astype(np.float64) + right.astype(np.float64)) / 2.0
    short = short_spectra(mono, sample_rate)
    peaks = long_peaks(mono, sample_rate)
    level = _level(left, right, short)
    attack, tempo = rhythm(mono, sample_rate, note_starts, tempo_bpm)
    return {
        "version": FEATURES_VERSION,
        "level": level,
        "brightness": _brightness(short),
        "roughness": _roughness(mono, sample_rate, short),
        "attack": attack,
        "register": register(mono, sample_rate).to_json(),
        "mode": key(peaks),
        "tempo": tempo,
    }


def _level(
    left: NDArray[np.floating[Any]], right: NDArray[np.floating[Any]], short: ShortSpectra
) -> dict[str, Any]:
    channels = (left, right)
    mean_square = sum(float(np.mean(np.square(c, dtype=np.float64))) for c in channels) / 2
    peak = max(float(np.max(np.abs(c))) for c in channels)
    clipped = sum(int(np.count_nonzero(np.abs(c) >= CLIP_LEVEL)) for c in channels)
    sounding = short.sounding
    return {
        "rms_dbfs": round(float(db(np.sqrt(mean_square))), 2),
        "peak_dbfs": round(float(db(peak)), 2),
        "loudest_dbfs": round(float(db(short.rms.max())), 2),
        "clipped_ratio": round(clipped / (len(left) + len(right)), 5),
        "sounding_ratio": round(float(np.mean(sounding)), 3),
        "silent": not bool(sounding.any()),
    }


def _weighted(values: Floats, weights: Floats) -> float | None:
    total = weights.sum()
    return float((values * weights).sum() / total) if total > 0 else None


def _brightness(short: ShortSpectra) -> dict[str, Any]:
    power = short.power[short.sounding]
    if len(power) == 0:
        return {"centroid_hz": None, "rolloff_hz": None}
    totals = power.sum(axis=1)
    centroid = (power * short.freqs).sum(axis=1) / np.maximum(totals, 1e-30)
    cumulative = np.cumsum(power, axis=1)
    rolloff = short.freqs[np.argmax(cumulative >= ROLLOFF_SHARE * totals[:, None], axis=1)]
    centroid_hz = _weighted(centroid, totals)
    rolloff_hz = _weighted(rolloff, totals)
    return {
        "centroid_hz": None if centroid_hz is None else round(centroid_hz, 1),
        "rolloff_hz": None if rolloff_hz is None else round(rolloff_hz, 1),
    }


def _roughness(signal: Floats, sample_rate: float, short: ShortSpectra) -> dict[str, Any]:
    """Roughness (app/render/roughness.py) and spectral flatness: 0 for a tone, 1 for noise."""
    value = roughness(signal, sample_rate)
    power = short.power[short.sounding][:, 1:] + 1e-20
    flatness = None
    if len(power):
        per_frame = np.exp(np.mean(np.log(power), axis=1)) / np.mean(power, axis=1)
        flatness = _weighted(per_frame, power.sum(axis=1))
    return {
        "value": None if value is None else round(value, 4),
        "flatness": None if flatness is None else round(flatness, 4),
    }
