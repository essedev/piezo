"""Sensory roughness: how much the sound's envelope flutters at 20 to 150 Hz, band by band.

Roughness is the buzz of amplitude modulation too fast to hear as a pulse and too slow to hear
as pitch: two partials 20 to 150 Hz apart in the same critical band, a low sawtooth, a growl,
noise. Following the modulation models of roughness (Daniel and Weber, 1997, simplified), the
signal is split into critical bands; in each band the envelope's modulation in that range,
relative to its mean, is the band's modulation depth, and bands count by their share of the
energy. A steady tone or a slow tremolo gives 0, white noise about 0.15, a low sawtooth or two
partials 20 Hz apart 0.3 to 0.5, a tone fully modulated at 70 Hz about 0.5.

Measured in one-second segments that count by their energy, silent ones not at all, so a rough
passage is not diluted by the silence around it.
"""

import numpy as np
from numpy.typing import NDArray

from app.render.spectrum import SILENCE_DBFS, Floats, db, frames

FRAME = 512
HOP = 96
SEGMENT_FRAMES = 500
MIN_SEGMENT_FRAMES = 100
MODULATION_HZ = (20.0, 150.0)
# Frames dropped on each side of where a band starts or stops sounding (about 25 ms).
EDGE_FRAMES = 12
# A band is sounding while its envelope is within this of its loudest in the segment.
BAND_FLOOR_DB = -30.0
# Critical band edges in Hz (Zwicker), up to the top of the hearing range.
BAND_EDGES_HZ = (
    0, 100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700,
    3150, 3700, 4400, 5300, 6400, 7700, 9500, 12000, 15500, 24000,
)  # fmt: skip


def _band_matrix(sample_rate: float) -> Floats:
    freqs = np.fft.rfftfreq(FRAME, 1.0 / sample_rate)
    edges = np.array(BAND_EDGES_HZ, dtype=float)
    band = np.clip(np.searchsorted(edges, freqs, side="right") - 1, 0, len(edges) - 2)
    matrix = np.zeros((len(freqs), len(edges) - 1))
    matrix[np.arange(len(freqs)), band] = 1.0
    return matrix


def _band_depths(envelope: Floats, in_range: NDArray[np.bool_]) -> tuple[Floats, Floats]:
    """Each band's modulation depth at roughness rates and its energy, over its steady part.

    Only frames where the band sounds, away from where it starts or stops, count: the edge of a
    note is a step, whose spectrum spreads into every modulation rate and would read as rough.
    """
    filtered = np.fft.irfft(
        np.fft.rfft(envelope - envelope.mean(axis=0), n=SEGMENT_FRAMES, axis=0) * in_range[:, None],
        n=SEGMENT_FRAMES,
        axis=0,
    )[: len(envelope)]
    kernel = np.ones(2 * EDGE_FRAMES + 1)
    floor = envelope.max(axis=0) * 10 ** (BAND_FLOOR_DB / 20)
    depths = np.zeros(envelope.shape[1])
    energies = np.zeros(envelope.shape[1])
    for band in range(envelope.shape[1]):
        on = (envelope[:, band] > floor[band]).astype(float)
        steady = np.convolve(on, kernel, mode="same") >= len(kernel) - 0.5
        if floor[band] <= 0 or not steady.any():
            continue
        level = envelope[steady, band]
        depths[band] = np.sqrt(np.mean(filtered[steady, band] ** 2)) / level.mean()
        energies[band] = np.sum(level**2)
    return depths, energies


def roughness(signal: Floats, sample_rate: float) -> float | None:
    """The energy-weighted modulation depth at roughness rates; None for silence."""
    bands = _band_matrix(sample_rate)
    window = np.hanning(FRAME)
    mod_freqs = np.fft.rfftfreq(SEGMENT_FRAMES, HOP / sample_rate)
    in_range = (mod_freqs >= MODULATION_HZ[0]) & (mod_freqs <= MODULATION_HZ[1])
    segment = SEGMENT_FRAMES * HOP
    values: list[float] = []
    weights: list[float] = []
    for start in range(0, max(1, len(signal) - FRAME + 1), segment):
        piece = signal[start : start + segment + FRAME]
        energy = float(np.mean(piece**2)) if len(piece) else 0.0
        if db(np.sqrt(energy)) <= SILENCE_DBFS:
            continue
        cut = frames(piece, FRAME, HOP)[:SEGMENT_FRAMES]
        if len(cut) < MIN_SEGMENT_FRAMES and values:
            continue  # a tail too short to measure modulation; earlier segments speak for it
        envelope = np.sqrt((np.abs(np.fft.rfft(cut * window, axis=1)) ** 2) @ bands)
        depths, energies = _band_depths(envelope, in_range)
        if energies.sum() <= 0:
            continue
        values.append(float((depths * energies).sum() / energies.sum()))
        weights.append(energy)
    if not values:
        return None
    return float(np.average(values, weights=weights))
