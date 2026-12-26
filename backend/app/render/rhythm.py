"""Time in a rendered signal: where sounds start (onsets), how fast they rise (attack) and the
pulse they make (tempo).

Onsets come from a 5 ms RMS envelope: a rise of at least ONSET_RISE_DB within 20 ms over the
loudest point just before, above the silence threshold. Synth sounds start with a level jump,
which this catches without a spectral onset detector; two notes tied without a new attack count
as one, as they sound.
"""

from itertools import pairwise
from typing import Any

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from app.render.spectrum import SILENCE_DBFS, Floats, db

ENVELOPE_MS = 5.0
ONSET_RISE_DB = 9.0
ONSET_RISE_MS = 20.0
# How far back "just before" reaches: half a cycle of the lowest note. A 5 ms envelope follows the
# wave itself under 100 Hz, and its dips must not pass for the quiet before a new sound.
ONSET_HOLD_MS = 25.0
# Where in the rise window the sound starts: from here on, this far above the level before.
ONSET_LOCATE_DB = 3.0
MIN_ONSET_GAP_MS = 60.0
# The longest attack worth measuring: past this the sound is a swell, reported as this.
MAX_ATTACK_MS = 1000.0
TEMPO_RANGE_BPM = (40.0, 240.0)
# Tempo grid: 10 ms bins. The prior prefers tempos near 120 BPM, one octave of spread, as
# listeners do when a pulse is ambiguous (half or double time).
TEMPO_BIN_S = 0.01
TEMPO_PRIOR_BPM = 120.0
MIN_ONSETS_FOR_TEMPO = 4
# The onset times a render reports: enough for ten minutes of sixteenths at 120 BPM.
MAX_ONSET_TIMES = 5000


def envelope(signal: Floats, sample_rate: float) -> tuple[Floats, float]:
    """The RMS envelope of a signal and its step in seconds."""
    size = max(1, int(sample_rate * ENVELOPE_MS / 1000))
    usable = len(signal) // size * size
    blocks = signal[:usable].reshape(-1, size) if usable else np.zeros((1, size))
    return np.sqrt(np.mean(blocks**2, axis=1)), size / sample_rate


def onsets(env: Floats, step: float) -> Floats:
    """The times in seconds where a sound starts."""
    level = db(env)
    lag = max(1, round(ONSET_RISE_MS / 1000 / step))
    # Before the render there is silence: a sound already there at the first sample starts.
    hold = max(1, round(ONSET_HOLD_MS / 1000 / step))
    held = sliding_window_view(np.pad(level, (hold - 1, 0), constant_values=SILENCE_DBFS), hold)
    before = np.concatenate([np.full(lag, SILENCE_DBFS), held.max(axis=1)[:-lag]])
    rise = level - before
    candidates = np.flatnonzero((rise >= ONSET_RISE_DB) & (level > SILENCE_DBFS))
    gap = MIN_ONSET_GAP_MS / 1000 / step
    found: list[int] = []
    for index in candidates:
        # The first step of a rise marks it; the onset is where the rise window goes
        # ONSET_LOCATE_DB above where it began and stays there, within one envelope step.
        start = max(0, int(index) - lag)
        under = np.flatnonzero(level[start : int(index) + 1] < before[index] + ONSET_LOCATE_DB)
        start += int(under[-1]) + 1 if len(under) else 0
        if found and start - found[-1] < gap:
            continue
        found.append(start)
    return np.array(found, dtype=float) * step


def attack_ms(env: Floats, step: float, starts: Floats) -> float | None:
    """The median time from 10% to 90% of the peak that follows each onset, in milliseconds."""
    times: list[float] = []
    span = int(MAX_ATTACK_MS / 1000 / step)
    bounds = [*(int(t / step) for t in starts), len(env)]
    for begin, following in pairwise(bounds):
        window = env[begin : min(following, begin + span)]
        if len(window) < 2:
            continue
        peak = int(np.argmax(window))
        top = window[peak]
        if top <= 0:
            continue
        rising = window[: peak + 1]
        low = int(np.argmax(rising >= 0.1 * top))
        high = int(np.argmax(rising >= 0.9 * top))
        times.append((high - low) * step * 1000)
    if not times:
        return None
    return min(float(np.median(times)), MAX_ATTACK_MS)


def tempo_bpm(starts: Floats) -> float | None:
    """The pulse of a list of onset times, from the autocorrelation of their impulse train."""
    if len(starts) < MIN_ONSETS_FOR_TEMPO:
        return None
    bins = np.round((starts - starts.min()) / TEMPO_BIN_S).astype(int)
    train = np.zeros(int(bins.max()) + 1)
    np.add.at(train, bins, 1.0)
    # Spread each onset over three bins: a hand-played note is rarely on the exact bin.
    train = np.convolve(train, [0.5, 1.0, 0.5], mode="same")
    acf = np.correlate(train, train, mode="full")[len(train) - 1 :]
    lag_min = int(60.0 / TEMPO_RANGE_BPM[1] / TEMPO_BIN_S)
    lag_max = min(int(60.0 / TEMPO_RANGE_BPM[0] / TEMPO_BIN_S), len(acf) - 2)
    if lag_max <= lag_min:
        return None
    lags = np.arange(lag_min, lag_max + 1)
    bpm = 60.0 / (lags * TEMPO_BIN_S)
    prior = np.exp(-0.5 * np.log2(bpm / TEMPO_PRIOR_BPM) ** 2)
    scores = acf[lags] * prior
    if scores.max() <= 0:
        return None
    best = int(np.argmax(scores))
    lag = float(lags[best])
    if 0 < best < len(lags) - 1:
        a, b, c = scores[best - 1], scores[best], scores[best + 1]
        curvature = a - 2 * b + c
        if curvature < 0:
            lag += 0.5 * (a - c) / curvature
    return 60.0 / (lag * TEMPO_BIN_S)


def rhythm(
    signal: Floats, sample_rate: float, note_starts: list[float] | None, moment_bpm: float | None
) -> tuple[dict[str, Any], dict[str, Any]]:
    """The attack and tempo features of a signal.

    The tempo is the moment's own when it has one, else the pulse of the notes the user
    played (when a keyboard hears them), else the pulse of the onsets in the audio.
    """
    env, step = envelope(signal, sample_rate)
    starts = onsets(env, step)
    attack = attack_ms(env, step, starts)
    sounding = np.flatnonzero(db(env) > SILENCE_DBFS)
    span = (sounding[-1] - sounding[0] + 1) * step if len(sounding) else 0.0
    bpm: float | None
    if moment_bpm is not None:
        bpm, source = moment_bpm, "moment"
    elif note_starts is not None and len(note_starts) >= MIN_ONSETS_FOR_TEMPO:
        bpm, source = tempo_bpm(np.array(sorted(note_starts))), "notes"
    else:
        bpm, source = tempo_bpm(starts), "audio"
    return (
        {
            "attack_ms": None if attack is None else round(attack, 1),
            "onsets": len(starts),
            "onset_times_s": [round(float(t), 3) for t in starts[:MAX_ONSET_TIMES]],
        },
        {
            "bpm": None if bpm is None else round(float(bpm), 1),
            "source": source if bpm is not None else None,
            "onset_rate_hz": round(len(starts) / float(span), 3) if span > 0 else 0.0,
        },
    )
