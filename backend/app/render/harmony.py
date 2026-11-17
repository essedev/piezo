"""Pitch and key of a rendered signal: the register it sits in and whether it sounds major or
minor.

Pitch follows YIN (de Cheveigné and Kawahara, 2002): the cumulative mean normalized difference
of each frame, computed through its autocorrelation, and the first dip below a threshold. Key
follows Krumhansl and Kessler: a chromagram of the spectral peaks correlated with their
major and minor key profiles in all twelve rotations.
"""

from dataclasses import dataclass
from typing import Any

import numpy as np

from app.render.spectrum import SILENCE_DBFS, Floats, Peaks, db, frame_blocks

PITCH_FRAME = 4096
PITCH_HOP = 2048
PITCH_RANGE_HZ = (30.0, 2000.0)
YIN_THRESHOLD = 0.15
# Less than this share of sounding frames with a pitch: the sound has no clear pitch.
MIN_VOICED_RATIO = 0.2
NOTE_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
# Krumhansl and Kessler's probe-tone ratings, from the tonic up.
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
# Below this correlation, or with major and minor this close, the mode is not called.
MIN_KEY_CORRELATION = 0.6
# Partials above this are mostly harmonics: they blur the chord instead of naming it.
CHROMA_MAX_HZ = 2000.0
MIN_MODE_MARGIN = 0.05


def note_name(midi: float) -> str:
    """The name of the nearest note, middle C (MIDI 60) being C4."""
    nearest = round(midi)
    return f"{NOTE_NAMES[nearest % 12]}{nearest // 12 - 1}"


def hz_to_midi(hz: Floats) -> Floats:
    """Frequencies as MIDI note numbers, fractional."""
    result: Floats = 69.0 + 12.0 * np.log2(hz / 440.0)
    return result


def frame_pitches(signal: Floats, sample_rate: float) -> tuple[Floats, int]:
    """The pitch in Hz of each sounding frame that has one, and how many frames sound."""
    lag_min = int(sample_rate / PITCH_RANGE_HZ[1])
    lag_max = min(int(sample_rate / PITCH_RANGE_HZ[0]), PITCH_FRAME // 2)
    pitches: list[float] = []
    sounding = 0
    for cut in frame_blocks(signal, PITCH_FRAME, PITCH_HOP):
        loud = cut[db(np.sqrt(np.mean(cut**2, axis=1))) > SILENCE_DBFS]
        sounding += len(loud)
        if len(loud):
            pitches += _yin(loud, sample_rate, lag_min, lag_max)
    return np.array(pitches), sounding


def _yin(cut: Floats, sample_rate: float, lag_min: int, lag_max: int) -> list[float]:
    """The pitch of each frame that has one, by YIN's first dip below the threshold."""
    # Autocorrelation without wrap-around, then YIN's difference d(t) = 2 (r(0) - r(t)).
    spectrum = np.fft.rfft(cut, n=2 * PITCH_FRAME, axis=1)
    acf = np.fft.irfft(np.abs(spectrum) ** 2, axis=1)[:, : lag_max + 2]
    diff = 2.0 * (acf[:, :1] - acf)
    diff[:, 0] = 0.0
    lags = np.arange(diff.shape[1])
    cumulative = np.cumsum(diff[:, 1:], axis=1)
    cmnd = np.ones_like(diff)
    cmnd[:, 1:] = diff[:, 1:] * lags[1:] / np.maximum(cumulative, 1e-20)
    pitches: list[float] = []
    for row in cmnd:
        below = np.flatnonzero(row[lag_min : lag_max + 1] < YIN_THRESHOLD)
        if len(below) == 0:
            continue
        lag = int(below[0]) + lag_min
        # Down to the bottom of the dip, then a parabola through it.
        while lag + 1 <= lag_max and row[lag + 1] < row[lag]:
            lag += 1
        a, b, c = row[lag - 1], row[lag], row[lag + 1]
        curvature = a - 2 * b + c
        refined = lag + (0.5 * (a - c) / curvature if curvature > 0 else 0.0)
        pitches.append(sample_rate / refined)
    return pitches


@dataclass(frozen=True)
class Register:
    """Where the sound sits in pitch: the median pitch and the span of the middle 80%."""

    pitch_hz: float | None
    voiced_ratio: float
    low_midi: float | None
    high_midi: float | None

    def to_json(self) -> dict[str, Any]:
        """The register as feature JSON."""
        midi = None if self.pitch_hz is None else float(hz_to_midi(np.array(self.pitch_hz)))
        return {
            "pitch_hz": rounded(self.pitch_hz, 2),
            "pitch_midi": rounded(midi, 2),
            "pitch_name": None if midi is None else note_name(midi),
            "low_midi": rounded(self.low_midi, 2),
            "high_midi": rounded(self.high_midi, 2),
            "voiced_ratio": round(self.voiced_ratio, 3),
        }


def rounded(value: float | None, digits: int) -> float | None:
    """A value rounded for the feature JSON, None kept."""
    return None if value is None else round(value, digits)


def register(signal: Floats, sample_rate: float) -> Register:
    """The register of a signal; no pitch when too few sounding frames have one."""
    pitches, sounding = frame_pitches(signal, sample_rate)
    ratio = len(pitches) / sounding if sounding else 0.0
    if ratio < MIN_VOICED_RATIO:
        return Register(pitch_hz=None, voiced_ratio=ratio, low_midi=None, high_midi=None)
    midi = hz_to_midi(pitches)
    return Register(
        pitch_hz=float(440.0 * 2 ** ((np.median(midi) - 69.0) / 12.0)),
        voiced_ratio=ratio,
        low_midi=float(np.percentile(midi, 10)),
        high_midi=float(np.percentile(midi, 90)),
    )


def chroma(peaks: Peaks) -> Floats:
    """The weight of each pitch class (C first) over the whole signal, summing to 1.

    Each peak below CHROMA_MAX_HZ adds its power relative to its frame's strongest peak, times
    the frame's level: loud passages count more, as they do for a listener. Power, not
    amplitude, so the upper harmonics of a note (its fifth, its major third) weigh little
    next to the fundamentals that make the chord.
    """
    present = (peaks.amps > 0) & (peaks.freqs <= CHROMA_MAX_HZ)
    if not present.any():
        return np.zeros(12)
    frame_top = np.maximum(peaks.amps.max(axis=1, keepdims=True), 1e-20)
    weights = (peaks.amps / frame_top) ** 2 * np.sqrt(peaks.energy)[:, None]
    classes = np.round(hz_to_midi(np.where(present, peaks.freqs, 440.0))).astype(int) % 12
    totals = np.bincount(classes[present], weights=weights[present], minlength=12)
    total = totals.sum()
    result: Floats = totals / total if total > 0 else totals
    return result


def key(peaks: Peaks) -> dict[str, Any]:
    """The best matching key and mode, with the correlation and how clear the mode is.

    `clarity` is the best correlation of the mode found minus the best of the other mode. A
    single note or an open fifth fits major and minor alike: then the mode is None.
    """
    weights = chroma(peaks)
    if not weights.any():
        return {"tonic": None, "mode": None, "correlation": None, "clarity": None}
    best: dict[str, tuple[float, int]] = {}
    for mode, profile in (("major", MAJOR_PROFILE), ("minor", MINOR_PROFILE)):
        scores = [float(np.corrcoef(weights, np.roll(profile, tonic))[0, 1]) for tonic in range(12)]
        tonic = int(np.argmax(scores))
        best[mode] = (scores[tonic], tonic)
    mode = "major" if best["major"][0] >= best["minor"][0] else "minor"
    other = "minor" if mode == "major" else "major"
    correlation, tonic = best[mode]
    clarity = correlation - best[other][0]
    called = correlation >= MIN_KEY_CORRELATION and clarity >= MIN_MODE_MARGIN
    return {
        "tonic": NOTE_NAMES[tonic] if correlation >= MIN_KEY_CORRELATION else None,
        "mode": mode if called else None,
        "correlation": round(correlation, 3),
        "clarity": round(clarity, 3),
    }
