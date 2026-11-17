"""Short-time spectra and spectral peaks of a rendered signal, shared by the audio features.

Two framings: short frames (2048 samples, about 43 ms at 48 kHz) follow the level and the
color of the sound in time; long frames (16384 samples, 2.9 Hz between bins) resolve the
partials of low notes for harmony. Long frames use a Blackman window, whose sidelobes stay below the
peak threshold, so a pure tone gives one peak.
"""

from collections.abc import Iterator
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

type Floats = NDArray[np.float64]

SHORT_FRAME = 2048
SHORT_HOP = 1024
LONG_FRAME = 16384
LONG_HOP = 8192
# A frame quieter than this (RMS, dB relative to full scale) is silence.
SILENCE_DBFS = -60.0
# Peaks weaker than this, relative to the strongest of their frame, are left out.
PEAK_FLOOR_DB = -50.0
MAX_PEAKS = 24
# Partials outside this band say little about pitch, harmony or roughness.
PEAK_BAND_HZ = (27.5, 8000.0)


def frames(signal: Floats, size: int, hop: int) -> Floats:
    """The signal cut into frames (rows), the last one padded with zeros."""
    return np.concatenate(list(frame_blocks(signal, size, hop, block=1 << 30)))


def frame_blocks(signal: Floats, size: int, hop: int, block: int = 128) -> Iterator[Floats]:
    """The frames of the signal (rows), at most `block` at a time, the last padded with zeros.

    A minute of audio cut into overlapping frames and transformed at once takes hundreds of
    MB; block by block it takes a few.
    """
    count = 1 + max(0, -(-(len(signal) - size) // hop))
    padded = np.zeros((count - 1) * hop + size)
    padded[: len(signal)] = signal
    view = np.lib.stride_tricks.sliding_window_view(padded, size)[::hop]
    for start in range(0, count, block):
        yield np.array(view[start : min(start + block, count)])


def db(values: Floats | float, floor: float = 1e-10) -> Floats:
    """Amplitudes in decibels, with a floor instead of minus infinity."""
    return 20.0 * np.log10(np.maximum(values, floor))


@dataclass(frozen=True)
class ShortSpectra:
    """Power spectra of the short frames, with each frame's RMS level."""

    power: Floats  # frames x bins
    freqs: Floats
    rms: Floats  # per frame, linear

    @property
    def sounding(self) -> NDArray[np.bool_]:
        """The frames louder than the silence threshold."""
        return db(self.rms) > SILENCE_DBFS


def short_spectra(signal: Floats, sample_rate: float) -> ShortSpectra:
    """The short-frame spectra of a signal."""
    window = np.hanning(SHORT_FRAME)
    powers: list[Floats] = []
    levels: list[Floats] = []
    for cut in frame_blocks(signal, SHORT_FRAME, SHORT_HOP):
        levels.append(np.sqrt(np.mean(cut**2, axis=1)))
        powers.append(np.abs(np.fft.rfft(cut * window, axis=1)) ** 2)
    freqs = np.fft.rfftfreq(SHORT_FRAME, 1.0 / sample_rate)
    return ShortSpectra(power=np.concatenate(powers), freqs=freqs, rms=np.concatenate(levels))


@dataclass(frozen=True)
class Peaks:
    """The strongest partials of each long frame: frequency in Hz and linear amplitude.

    Rows are frames; unused slots have amplitude 0. `energy` is each frame's mean square, to
    weight frames by how loud they are.
    """

    freqs: Floats  # frames x MAX_PEAKS
    amps: Floats  # frames x MAX_PEAKS
    energy: Floats  # per frame


def long_peaks(signal: Floats, sample_rate: float) -> Peaks:
    """The spectral peaks of the long frames of a signal, frequencies refined by a parabola."""
    window = np.blackman(LONG_FRAME)
    bin_hz = sample_rate / LONG_FRAME
    low = int(np.ceil(PEAK_BAND_HZ[0] / bin_hz))
    high = min(int(PEAK_BAND_HZ[1] / bin_hz), LONG_FRAME // 2 - 1)
    rows: list[tuple[Floats, Floats]] = []
    energies: list[Floats] = []
    for cut in frame_blocks(signal, LONG_FRAME, LONG_HOP, block=16):
        energies.append(np.mean(cut**2, axis=1))
        magnitude = np.abs(np.fft.rfft(cut * window, axis=1))
        rows += [_peaks(mag, low, high, bin_hz) for mag in magnitude]
    return Peaks(
        freqs=np.array([f for f, _ in rows]),
        amps=np.array([a for _, a in rows]),
        energy=np.concatenate(energies),
    )


def _peaks(mag: Floats, low: int, high: int, bin_hz: float) -> tuple[Floats, Floats]:
    """The strongest peaks of one magnitude spectrum, zero-padded to MAX_PEAKS."""
    freqs = np.zeros(MAX_PEAKS)
    amps = np.zeros(MAX_PEAKS)
    top = mag.max()
    if top <= 0.0:
        return freqs, amps
    inner = mag[low : high + 1]
    is_peak = (inner > mag[low - 1 : high]) & (inner >= mag[low + 1 : high + 2])
    is_peak &= inner > top * 10 ** (PEAK_FLOOR_DB / 20)
    bins = np.flatnonzero(is_peak) + low
    if len(bins) == 0:
        return freqs, amps
    bins = bins[np.argsort(mag[bins])[::-1][:MAX_PEAKS]]
    left, centre, right = (np.log(mag[bins + k] + 1e-20) for k in (-1, 0, 1))
    curvature = left - 2 * centre + right
    safe = np.where(curvature < 0, curvature, -1.0)
    shift = np.where(curvature < 0, 0.5 * (left - right) / safe, 0.0)
    freqs[: len(bins)] = (bins + shift) * bin_hz
    amps[: len(bins)] = mag[bins]
    return freqs, amps
